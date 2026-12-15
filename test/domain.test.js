import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { MaintenanceService, computeDurations } from '../src/domain.js';
import { MIN, HOUR, T0, USERS, createTestClock } from './helpers.js';

function setup(start = T0) {
  const db = openDatabase(':memory:');
  const clock = createTestClock(start);
  const svc = new MaintenanceService(db, clock.now);
  return { db, clock, svc };
}

function expectAppError(fn, status, code, extraCheck = null) {
  assert.throws(fn, (error) => {
    assert.equal(error.name, 'AppError');
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    if (extraCheck) extraCheck(error);
    return true;
  });
}

function dbState(db) {
  return {
    spares: db.prepare('SELECT id, on_hand, reserved, available, low_stock_alerted FROM spares ORDER BY id').all().map((r) => ({ ...r })),
    reservations: db.prepare('SELECT id, pm_id, qty, original_qty, qty_preempted, qty_consumed, status FROM reservations ORDER BY id').all().map((r) => ({ ...r })),
    pms: db.prepare('SELECT id, status, risk_reason FROM pm_schedules ORDER BY id').all().map((r) => ({ ...r })),
    prs: db.prepare('SELECT id, spare_id, status, qty_requested FROM purchase_requisitions ORDER BY id').all().map((r) => ({ ...r })),
    notifications: db.prepare('SELECT user_id, type, title, entity_id FROM notifications ORDER BY user_id, type, title').all().map((r) => ({ ...r })),
    activity: db.prepare('SELECT type, message FROM activity_log ORDER BY id').all().map((r) => ({ ...r })),
    consumptions: db.prepare('SELECT id, wo_id, spare_id, qty, free_qty, preempted_qty FROM spare_consumptions ORDER BY id').all().map((r) => ({ ...r })),
    preemptions: db.prepare('SELECT pm_id, spare_id, work_order_id, qty FROM preemptions ORDER BY id').all().map((r) => ({ ...r })),
    wos: db.prepare('SELECT id, status, first_started_at, resolved_at, closed_at FROM work_orders ORDER BY id').all().map((r) => ({ ...r })),
  };
}

function spareBy(db, id) {
  return { ...db.prepare('SELECT * FROM spares WHERE id = ?').get(id) };
}

// ---------------------------------------------------------------------------
// Seed, invariants, initial PR reconciliation
// ---------------------------------------------------------------------------

test('seed: stock invariants, PM coverage, initial PRs and notifications', () => {
  const { db, svc } = setup();
  try {
    const spares = Object.fromEntries(svc.listSpares().map((s) => [s.id, s]));
    assert.deepEqual(
      ['SP-BRG-6205', 'SP-BELT-HTD', 'SP-FILT-10U', 'SP-COOL-20L'].map((id) => [id, spares[id].on_hand, spares[id].reserved, spares[id].available]),
      [
        ['SP-BRG-6205', 3, 3, 0],
        ['SP-BELT-HTD', 2, 1, 1],
        ['SP-FILT-10U', 6, 1, 5],
        ['SP-COOL-20L', 1, 0, 1],
      ]
    );
    for (const spare of Object.values(spares)) {
      assert.ok(spare.on_hand >= 0);
      assert.ok(spare.reserved >= 0);
      assert.equal(spare.available, spare.on_hand - spare.reserved);
      assert.equal(spare.reserved_from_reservations, spare.reserved, `${spare.id} reserved must equal active reservations`);
      assert.equal(spare.reservations_consistent, true);
    }
    assert.deepEqual(
      spares['SP-BRG-6205'].active_reservations.map((r) => [r.pm_id, r.qty]),
      [['PM-M01', 2], ['PM-M09', 1]]
    );
    assert.equal(spares['SP-BRG-6205'].low_stock, true);
    assert.equal(spares['SP-BELT-HTD'].low_stock, true);
    assert.equal(spares['SP-COOL-20L'].low_stock, true);
    assert.equal(spares['SP-FILT-10U'].low_stock, false);

    const pms = svc.listPmSchedules();
    assert.equal(pms.length, 4);
    for (const pm of pms) {
      assert.equal(pm.status, 'SCHEDULED');
      assert.equal(pm.reserved_qty, pm.qty_required);
      assert.equal(pm.reserved_qty, pm.qty_required);
      assert.equal(pm.shortfall, 0);
    }
    assert.equal(pms.find((p) => p.id === 'PM-M07').overdue, true);
    assert.equal(pms.find((p) => p.id === 'PM-M01').overdue, false);
    assert.equal(pms.find((p) => p.id === 'PM-M09').overdue, false);

    // One initial PR for each item already at/below reorder point.
    const prs = svc.listPurchaseRequisitions();
    assert.equal(prs.length, 3);
    const prBySpare = Object.fromEntries(prs.map((p) => [p.spare_id, p]));
    assert.equal(prBySpare['SP-BRG-6205'].id, 'PR-1001');
    assert.equal(prBySpare['SP-BRG-6205'].qty_requested, 4);
    assert.equal(prBySpare['SP-BRG-6205'].trigger_available, 0);
    assert.equal(prBySpare['SP-BRG-6205'].status, 'OPEN');
    assert.equal(prBySpare['SP-BELT-HTD'].id, 'PR-1002');
    assert.equal(prBySpare['SP-BELT-HTD'].qty_requested, 1);
    assert.equal(prBySpare['SP-BELT-HTD'].trigger_available, 1);
    assert.equal(prBySpare['SP-COOL-20L'].id, 'PR-1003');
    assert.equal(prBySpare['SP-COOL-20L'].qty_requested, 2);
    assert.equal(prBySpare['SP-COOL-20L'].trigger_available, 1);
    assert.equal(prBySpare['SP-FILT-10U'], undefined);

    assert.equal(svc.listNotifications('u_mohan').unread_count, 3);
    assert.equal(svc.listNotifications('u_manager').unread_count, 3);
    assert.equal(svc.listNotifications('u_priya').unread_count, 0);
    assert.equal(svc.listNotifications('u_arun').unread_count, 0);
    assert.ok(svc.listNotifications('u_mohan').notifications.every((n) => n.type === 'LOW_STOCK_PR'));
    assert.equal(svc.listActivity().filter((a) => a.type === 'PR_CREATED').length, 3);

    const assets = Object.fromEntries(svc.listAssets().map((a) => [a.id, a]));
    assert.equal(assets.M05.status, 'BREAKDOWN');
    assert.equal(assets.M05.active_breakdown_wo_id, 'WO-401');
    assert.equal(assets.M01.status, 'RUNNING');
    assert.equal(assets.M07.status, 'RUNNING');
    assert.equal(assets.M09.status, 'RUNNING');

    const wos = Object.fromEntries(svc.listWorkOrders().map((w) => [w.id, w]));
    assert.equal(wos['WO-398'].status, 'CLOSED');
    assert.equal(wos['WO-399'].type, 'PM');
    assert.equal(wos['WO-401'].status, 'WAITING_FOR_PARTS');
    assert.equal(wos['WO-401'].needed_satisfied, false);
    assert.equal(wos['WO-401'].durations.total_ms, 30 * MIN);
    assert.equal(wos['WO-401'].durations.wait_ms, 15 * MIN);
    assert.equal(wos['WO-401'].durations.wrench_ms, 0);
    assert.equal(wos['WO-401'].durations.other_ms, 15 * MIN);
    assert.equal(wos['WO-401'].durations.active_wait, true);
    assert.equal(wos['WO-398'].durations.total_ms, 3 * HOUR);
    assert.equal(wos['WO-398'].durations.wrench_ms, 150 * MIN);
    assert.equal(wos['WO-398'].durations.other_ms, 30 * MIN);

    // The database itself rejects invariant-breaking writes.
    assert.throws(() => db.prepare("UPDATE spares SET reserved = on_hand + 1 WHERE id = 'SP-BRG-6205'").run(), /CHECK/i);
    assert.throws(() => db.prepare("UPDATE spares SET on_hand = -1 WHERE id = 'SP-BRG-6205'").run(), /CHECK/i);
    assert.throws(() => db.prepare("UPDATE spares SET available = 99 WHERE id = 'SP-BRG-6205'").run(), /generated/i);
    assert.deepEqual(
      [spareBy(db, 'SP-BRG-6205').on_hand, spareBy(db, 'SP-BRG-6205').reserved, spareBy(db, 'SP-BRG-6205').available],
      [3, 3, 0]
    );
  } finally {
    db.close();
  }
});

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

test('metrics: PM excluded; open WO-401 excluded from MTTR but counts as MTBF failure event', () => {
  const { db, svc } = setup();
  try {
    const metrics = svc.getMetrics();
    assert.equal(metrics.plant.resolved_breakdown_count, 2);
    assert.equal(metrics.plant.open_breakdown_count, 1);
    assert.equal(metrics.plant.mttr_ms, 11250000); // mean(3h, 3h15m) = 3h07m30s
    assert.equal(metrics.plant.avg_wrench_ms, 9900000); // mean(2h30m, 3h) = 2h45m
    assert.equal(metrics.plant.avg_wait_ms, 0);
    assert.equal(metrics.plant.avg_other_ms, 1350000); // 22m30s
    assert.deepEqual(metrics.plant.included_wo_ids, ['WO-398', 'WO-400']);
    assert.deepEqual(metrics.plant.excluded_from_mttr.map((x) => [x.wo_id, x.reason]), [
      ['WO-399', 'PLANNED_PM'],
      ['WO-401', 'STILL_OPEN_NO_RESTORE_TIME'],
    ]);
    assert.equal(metrics.plant.excluded_pm_wo_count, 1);
    assert.equal(metrics.plant.mtbf_ms, null);

    const byId = Object.fromEntries(metrics.assets.map((a) => [a.asset_id, a]));

    const m01 = byId.M01;
    assert.equal(m01.failure_count, 1);
    assert.equal(m01.resolved_breakdown_count, 1);
    assert.equal(m01.mttr_ms, 3 * HOUR);
    assert.equal(m01.avg_wrench_ms, 150 * MIN);
    assert.equal(m01.avg_wait_ms, 0);
    assert.equal(m01.avg_other_ms, 30 * MIN);
    assert.equal(m01.mtbf_ms, null);
    assert.equal(m01.mtbf_status, 'INSUFFICIENT_DATA');
    assert.deepEqual(m01.mttr_work_orders.map((w) => w.wo_id), ['WO-398']);
    assert.deepEqual(m01.excluded_from_mttr.map((x) => [x.wo_id, x.reason]), [['WO-399', 'PLANNED_PM']]);
    assert.deepEqual(m01.mtbf_events.map((x) => x.wo_id), ['WO-398']);
    assert.deepEqual(m01.excluded_from_mtbf.map((x) => x.wo_id), ['WO-399']);
    assert.deepEqual(m01.intervals, []);

    const m05 = byId.M05;
    assert.equal(m05.failure_count, 2);
    assert.equal(m05.resolved_breakdown_count, 1);
    assert.equal(m05.mttr_ms, 11700000); // 3h15m from WO-400 only
    assert.equal(m05.avg_wrench_ms, 3 * HOUR);
    assert.equal(m05.avg_wait_ms, 0);
    assert.equal(m05.avg_other_ms, 15 * MIN);
    assert.equal(m05.mtbf_ms, 314100000); // 87h15m = 87.25h
    assert.equal(m05.mtbf_hours, 87.25);
    assert.equal(m05.mtbf_status, 'OK');
    assert.deepEqual(m05.mttr_work_orders.map((w) => w.wo_id), ['WO-400']);
    assert.deepEqual(m05.excluded_from_mttr.map((x) => [x.wo_id, x.reason]), [['WO-401', 'STILL_OPEN_NO_RESTORE_TIME']]);
    assert.deepEqual(m05.mtbf_events.map((x) => [x.wo_id, x.resolved]), [['WO-400', true], ['WO-401', false]]);
    assert.equal(m05.intervals.length, 1);
    assert.equal(m05.intervals[0].from_wo, 'WO-400');
    assert.equal(m05.intervals[0].to_wo, 'WO-401');
    assert.equal(m05.intervals[0].ms, 314100000);
    assert.deepEqual(m05.open_breakdown_wo_ids, ['WO-401']);
    assert.deepEqual(m05.excluded_from_mtbf, []);

    assert.equal(byId.M07.mttr_ms, null);
    assert.equal(byId.M07.mtbf_ms, null);
    assert.equal(byId.M07.mtbf_status, 'NO_BREAKDOWNS');
    assert.equal(byId.M09.mtbf_status, 'NO_BREAKDOWNS');
    assert.ok(metrics.definitions.mttr.length > 20);
  } finally {
    db.close();
  }
});

test('metrics: WO-401 joins MTTR after resolution with wrench/wait split; closing does not alter metrics', () => {
  const { db, clock, svc } = setup();
  try {
    clock.advance(1 * MIN); // 02:46
    svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true });
    clock.advance(30 * MIN); // 03:16
    const resolved = svc.transitionWorkOrder(USERS.arun, 'WO-401', 'RESOLVED');
    assert.equal(resolved.status, 'RESOLVED');
    assert.equal(resolved.durations.total_ms, 61 * MIN);
    assert.equal(resolved.durations.wrench_ms, 30 * MIN);
    assert.equal(resolved.durations.wait_ms, 16 * MIN);
    assert.equal(resolved.durations.other_ms, 15 * MIN);

    let metrics = svc.getMetrics();
    let m05 = metrics.assets.find((a) => a.asset_id === 'M05');
    assert.equal(m05.resolved_breakdown_count, 2);
    assert.equal(m05.mttr_ms, 7680000); // mean(195m, 61m) = 128m
    assert.equal(m05.avg_wrench_ms, 6300000); // mean(180m, 30m) = 105m
    assert.equal(m05.avg_wait_ms, 480000); // mean(0m, 16m) = 8m
    assert.equal(m05.avg_other_ms, 900000); // 15m
    assert.equal(m05.avg_wrench_ms + m05.avg_wait_ms + m05.avg_other_ms, m05.mttr_ms);
    assert.equal(m05.mtbf_ms, 314100000);
    assert.deepEqual(m05.mttr_work_orders.map((w) => w.wo_id), ['WO-400', 'WO-401']);
    assert.deepEqual(m05.excluded_from_mttr, []);
    assert.deepEqual(m05.excluded_from_mtbf, []);
    assert.deepEqual(m05.mtbf_events.map((x) => [x.wo_id, x.resolved]), [['WO-400', true], ['WO-401', true]]);
    assert.deepEqual(m05.open_breakdown_wo_ids, []);

    assert.equal(metrics.plant.resolved_breakdown_count, 3);
    assert.equal(metrics.plant.mttr_ms, 8720000); // 145m20s mean over 3
    assert.equal(metrics.plant.avg_wrench_ms, 7200000);
    assert.equal(metrics.plant.avg_wait_ms, 320000);
    assert.equal(metrics.plant.avg_other_ms, 1200000);
    assert.equal(metrics.plant.open_breakdown_count, 0);
    assert.deepEqual(metrics.plant.included_wo_ids, ['WO-398', 'WO-400', 'WO-401']);
    assert.deepEqual(metrics.plant.excluded_from_mttr.map((x) => x.wo_id), ['WO-399']);

    // Closing later must not change restoration time or wrench/wait durations.
    clock.advance(5 * MIN);
    const closed = svc.transitionWorkOrder(USERS.arun, 'WO-401', 'CLOSED');
    assert.equal(closed.closed_at, new Date(T0 + 36 * MIN).toISOString());
    metrics = svc.getMetrics();
    m05 = metrics.assets.find((a) => a.asset_id === 'M05');
    assert.equal(m05.mttr_ms, 7680000);
    assert.equal(m05.avg_wrench_ms, 6300000);
    assert.equal(m05.avg_wait_ms, 480000);
    assert.equal(m05.avg_other_ms, 900000);
    assert.equal(m05.mtbf_ms, 314100000);
  } finally {
    db.close();
  }
});

// ---------------------------------------------------------------------------
// Emergency issue / preemption
// ---------------------------------------------------------------------------

test('emergency issue on WO-401 preempts PM-M09 (latest due), updates stock/PM/WO atomically and notifies Priya + Mohan', () => {
  const { db, clock, svc } = setup();
  try {
    clock.advance(1 * MIN); // 02:46
    const preview = svc.previewIssue('WO-401', 'SP-BRG-6205', 1, true);
    assert.equal(preview.can_fulfil, true);
    assert.equal(preview.free_qty_used, 0);
    assert.equal(preview.shortfall, 1);
    assert.equal(preview.available_before, 0);
    assert.equal(preview.preemptions.length, 1);
    assert.equal(preview.preemptions[0].pm_id, 'PM-M09');
    assert.equal(preview.preemptions[0].take, 1);
    assert.equal(preview.preemptions[0].reserved_after, 0);
    assert.equal(preview.preemptions[0].pm_status_after, 'AT_RISK');
    assert.deepEqual(preview.projected, { on_hand: 2, reserved: 2, available: 0 });
    assert.equal(spareBy(db, 'SP-BRG-6205').on_hand, 3, 'preview must not mutate stock');

    const result = svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true });

    // Stock + reservation invariant
    const brg = spareBy(db, 'SP-BRG-6205');
    assert.deepEqual([brg.on_hand, brg.reserved, brg.available], [2, 2, 0]);
    assert.equal(brg.low_stock_alerted, 1);
    const resM09 = db.prepare("SELECT * FROM reservations WHERE id = 'RES-PM-M09'").get();
    assert.deepEqual([resM09.qty, resM09.qty_preempted, resM09.status], [0, 1, 'PREEMPTED']);
    const resM01 = db.prepare("SELECT * FROM reservations WHERE id = 'RES-PM-M01'").get();
    assert.deepEqual([resM01.qty, resM01.qty_preempted, resM01.status], [2, 0, 'ACTIVE']);
    for (const row of svc.listSpares()) {
      assert.equal(row.reserved_from_reservations, row.reserved);
      assert.ok(row.on_hand >= 0 && row.reserved >= 0 && row.available >= 0);
    }

    // PM statuses
    const pms = Object.fromEntries(svc.listPmSchedules().map((p) => [p.id, p]));
    assert.equal(pms['PM-M09'].status, 'AT_RISK');
    assert.equal(pms['PM-M09'].reserved_qty, 0);
    assert.equal(pms['PM-M09'].preempted_qty, 1);
    assert.equal(pms['PM-M09'].shortfall, 1);
    assert.match(pms['PM-M09'].risk_reason, /Missing 1 of 1/);
    assert.match(pms['PM-M09'].risk_reason, /WO-401/);
    assert.equal(pms['PM-M09'].preemptions.length, 1);
    assert.equal(pms['PM-M09'].preemptions[0].work_order_id, 'WO-401');
    assert.equal(pms['PM-M01'].status, 'SCHEDULED');
    assert.equal(pms['PM-M01'].reserved_qty, 2);
    assert.equal(pms['PM-M01'].risk_reason, null);
    assert.equal(pms['PM-M05'].status, 'SCHEDULED');
    assert.equal(pms['PM-M01'].status, 'SCHEDULED');

    // Work order resumed + consumption evidence
    const wo = svc.getWorkOrder('WO-401');
    assert.equal(wo.status, 'IN_PROGRESS');
    assert.equal(wo.needed_satisfied, true);
    assert.equal(wo.durations.total_ms, 31 * MIN);
    assert.equal(wo.durations.wait_ms, 16 * MIN);
    assert.equal(wo.durations.wrench_ms, 0);
    assert.equal(wo.durations.other_ms, 15 * MIN);
    assert.equal(wo.durations.active_wrench, true);
    assert.equal(wo.events.at(-1).from_status, 'WAITING_FOR_PARTS');
    assert.equal(wo.events.at(-1).to_status, 'IN_PROGRESS');
    assert.equal(wo.events.at(-1).at, new Date(T0 + 1 * MIN).toISOString());
    assert.equal(wo.consumptions.length, 1);
    assert.equal(wo.consumptions[0].spare_id, 'SP-BRG-6205');
    assert.deepEqual(
      [wo.consumptions[0].qty, wo.consumptions[0].free_qty, wo.consumptions[0].preempted_qty, wo.consumptions[0].unit_cost, wo.consumptions[0].total_cost],
      [1, 0, 1, 8500, 8500]
    );
    assert.equal(wo.consumptions[0].preemptions.length, 1);
    assert.equal(wo.consumptions[0].preemptions[0].pm_id, 'PM-M09');
    assert.equal(wo.consumptions[0].preemptions[0].pm_asset_id, 'M09');
    assert.equal(result.preemptions[0].pm_id, 'PM-M09');
    assert.equal(result.purchase_requisition_created, null);

    // Notifications: one summary each for Priya and Mohan, none for Arun/Manager.
    const priya = svc.listNotifications('u_priya');
    const mohan = svc.listNotifications('u_mohan');
    const manager = svc.listNotifications('u_manager');
    assert.equal(priya.unread_count, 1);
    assert.equal(mohan.unread_count, 4); // 3 initial PR alerts + 1 preemption
    assert.equal(manager.unread_count, 3);
    assert.equal(svc.listNotifications('u_arun').unread_count, 0);
    const pn = priya.notifications[0];
    const mn = mohan.notifications.find((n) => n.type === 'PM_AT_RISK');
    assert.equal(pn.type, 'PM_AT_RISK');
    assert.equal(mn.type, 'PM_AT_RISK');
    assert.equal(pn.title, 'PM AT_RISK — emergency preemption for WO-401');
    assert.equal(pn.title, mn.title);
    assert.equal(pn.body, mn.body);
    assert.equal(pn.entity_type, 'work_order');
    assert.equal(pn.entity_id, 'WO-401');
    assert.match(pn.body, /PM-M09/);
    assert.match(pn.body, /M09 Boring Mill/);
    assert.match(pn.body, /WO-401/);
    assert.doesNotMatch(pn.body, /PM-M01/);
    assert.equal(pn.read_at, null);

    // No duplicate PR for the same low-stock item; activity recorded.
    const prs = svc.listPurchaseRequisitions();
    assert.equal(prs.length, 3);
    assert.equal(prs.filter((p) => p.spare_id === 'SP-BRG-6205' && p.status === 'OPEN').length, 1);
    assert.equal(svc.listActivity()[0].type, 'EMERGENCY_PREEMPTION');
    assert.match(svc.listActivity()[0].message, /PM-M09/);
  } finally {
    db.close();
  }
});

test('preemption order is latest PM due first with partial reservation take when 2 bearings are needed', () => {
  const { db, clock, svc } = setup();
  try {
    clock.advance(1 * MIN);
    const result = svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 2, allow_preempt: true });

    assert.deepEqual(result.preemptions.map((p) => [p.pm_id, p.qty, p.reserved_before, p.reserved_after]), [
      ['PM-M09', 1, 1, 0],
      ['PM-M01', 1, 2, 1],
    ]);
    const brg = spareBy(db, 'SP-BRG-6205');
    assert.deepEqual([brg.on_hand, brg.reserved, brg.available], [1, 1, 0]);

    const resM09 = db.prepare("SELECT * FROM reservations WHERE id = 'RES-PM-M09'").get();
    assert.deepEqual([resM09.qty, resM09.qty_preempted, resM09.status], [0, 1, 'PREEMPTED']);
    const resM01 = db.prepare("SELECT * FROM reservations WHERE id = 'RES-PM-M01'").get();
    assert.deepEqual([resM01.qty, resM01.qty_preempted, resM01.status], [1, 1, 'ACTIVE']);

    const pms = Object.fromEntries(svc.listPmSchedules().map((p) => [p.id, p]));
    assert.equal(pms['PM-M09'].status, 'AT_RISK');
    assert.equal(pms['PM-M01'].status, 'AT_RISK');
    assert.equal(pms['PM-M01'].reserved_qty, 1);
    assert.equal(pms['PM-M01'].shortfall, 1);
    assert.match(pms['PM-M01'].risk_reason, /Missing 1 of 2/);
    assert.equal(pms['PM-M05'].status, 'SCHEDULED');

    const priya = svc.listNotifications('u_priya');
    assert.equal(priya.unread_count, 1, 'one summary per recipient per issue, not one per preempted PM');
    assert.match(priya.notifications[0].body, /PM-M01/);
    assert.match(priya.notifications[0].body, /PM-M09/);
    assert.match(priya.notifications[0].title, /WO-401/);
    assert.equal(svc.listNotifications('u_mohan').unread_count, 4);

    const wo = svc.getWorkOrder('WO-401');
    assert.deepEqual(
      [wo.consumptions[0].qty, wo.consumptions[0].free_qty, wo.consumptions[0].preempted_qty, wo.consumptions[0].total_cost],
      [2, 0, 2, 17000]
    );
    assert.equal(wo.consumptions[0].preemptions.length, 2);
    assert.equal(svc.listPurchaseRequisitions().length, 3);
  } finally {
    db.close();
  }
});

test('preemption requires explicit consent and only applies to breakdown work orders; failures have no side effects', () => {
  const { db, svc } = setup();
  try {
    const baseline = dbState(db);

    expectAppError(
      () => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1 }),
      409,
      'PREEMPTION_NOT_ENABLED',
      (error) => {
        assert.equal(error.details.reason, 'PREEMPTION_NOT_ENABLED');
        assert.equal(error.details.available, 0);
        assert.equal(error.details.shortfall, 1);
        assert.equal(error.details.remaining_shortfall, 1);
        assert.equal(error.details.preemptions.length, 0, 'no preemption is planned unless explicitly enabled');
      }
    );
    assert.deepEqual(dbState(db), baseline);

    expectAppError(
      () => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: false }),
      409,
      'PREEMPTION_NOT_ENABLED'
    );
    assert.deepEqual(dbState(db), baseline);

    // A PM-type work order may never preempt, even with allow_preempt: true.
    const pmWo = svc.createWorkOrder(USERS.arun, {
      asset_id: 'M01', type: 'PM', description: 'PM job for unit test', needed_spare_id: 'SP-BRG-6205', needed_qty: 1,
    });
    assert.equal(pmWo.status, 'OPEN');
    const afterPmWo = dbState(db);
    const preview = svc.previewIssue(pmWo.id, 'SP-BRG-6205', 1, true);
    assert.equal(preview.can_fulfil, false);
    assert.equal(preview.reason, 'PREEMPTION_ONLY_FOR_BREAKDOWNS');
    assert.deepEqual(preview.preemptions, []);
    assert.equal(preview.preemption_allowed, false);

    expectAppError(
      () => svc.issueSpare(USERS.arun, pmWo.id, { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true }),
      409,
      'INSUFFICIENT_STOCK',
      (error) => {
        assert.equal(error.details.reason, 'PREEMPTION_ONLY_FOR_BREAKDOWNS');
        assert.equal(error.details.remaining_shortfall, 1);
        assert.deepEqual(error.details.preemptions, []);
      }
    );
    assert.deepEqual(dbState(db), afterPmWo);

    // Closed work orders cannot receive spares at all.
    expectAppError(
      () => svc.issueSpare(USERS.arun, 'WO-398', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true }),
      409,
      'WORK_ORDER_NOT_ACTIVE'
    );
    expectAppError(
      () => svc.previewIssue('WO-398', 'SP-BRG-6205', 1, true),
      409,
      'WORK_ORDER_NOT_ACTIVE'
    );
    assert.deepEqual(dbState(db), afterPmWo);

    // Validation errors
    expectAppError(() => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 0, allow_preempt: true }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1.5, allow_preempt: true }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 'abc', allow_preempt: true }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: 'yes' }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-NOPE', qty: 1, allow_preempt: true }), 404, 'SPARE_NOT_FOUND');
    expectAppError(() => svc.issueSpare(USERS.arun, 'WO-999', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true }), 404, 'WORK_ORDER_NOT_FOUND');
    assert.deepEqual(dbState(db), afterPmWo);
  } finally {
    db.close();
  }
});

test('insufficient free + reserved stock rolls back the entire issue (no partial preemption or notification)', () => {
  const { db, clock, svc } = setup();
  try {
    clock.advance(1 * MIN);
    const baseline = dbState(db);

    const preview = svc.previewIssue('WO-401', 'SP-BRG-6205', 4, true);
    assert.equal(preview.can_fulfil, false);
    assert.equal(preview.reason, 'INSUFFICIENT_TOTAL_STOCK');
    assert.equal(preview.free_qty_used, 0);
    assert.equal(preview.shortfall, 4);
    assert.equal(preview.preempted_qty, 3);
    assert.equal(preview.remaining_shortfall, 1);
    assert.equal(preview.projected, null);
    assert.deepEqual(preview.preemptions.map((p) => [p.pm_id, p.take, p.reserved_after]), [['PM-M09', 1, 0], ['PM-M01', 2, 0]]);

    expectAppError(
      () => svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 4, allow_preempt: true }),
      409,
      'INSUFFICIENT_STOCK',
      (error) => {
        assert.equal(error.details.reason, 'INSUFFICIENT_TOTAL_STOCK');
        assert.equal(error.details.remaining_shortfall, 1);
        assert.equal(error.details.available, 0);
        assert.equal(error.details.reserved, 3);
        assert.equal(error.details.preemption_allowed, true);
      }
    );
    assert.deepEqual(dbState(db), baseline);

    // A fulfilable preview for 3 changes nothing either, then the real issue succeeds fully.
    const preview3 = svc.previewIssue('WO-401', 'SP-BRG-6205', 3, true);
    assert.equal(preview3.can_fulfil, true);
    assert.equal(preview3.preempted_qty, 3);
    assert.deepEqual(preview3.projected, { on_hand: 0, reserved: 0, available: 0 });
    assert.deepEqual(dbState(db), baseline);

    const result = svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 3, allow_preempt: true });
    assert.equal(result.preemptions.length, 2);
    const brg = spareBy(db, 'SP-BRG-6205');
    assert.deepEqual([brg.on_hand, brg.reserved, brg.available], [0, 0, 0]);
    const pms = Object.fromEntries(svc.listPmSchedules().map((p) => [p.id, p]));
    assert.equal(pms['PM-M09'].status, 'AT_RISK');
    assert.equal(pms['PM-M01'].status, 'AT_RISK');
    assert.equal(pms['PM-M01'].reserved_qty, 0);
    assert.equal(pms['PM-M05'].status, 'SCHEDULED');
  } finally {
    db.close();
  }
});

// ---------------------------------------------------------------------------
// Lifecycle and durations
// ---------------------------------------------------------------------------

test('work-order lifecycle enforces transitions, records timestamps and splits wrench vs waiting time', () => {
  const { db, clock, svc } = setup();
  try {
    const created = svc.createWorkOrder(USERS.arun, {
      asset_id: 'M01', description: '  Spindle vibration under load  ', needed_spare_id: 'SP-FILT-10U', needed_qty: 2,
    });
    assert.equal(created.id, 'WO-402');
    assert.equal(created.type, 'BREAKDOWN');
    assert.equal(created.status, 'OPEN');
    assert.equal(created.description, 'Spindle vibration under load');
    assert.equal(created.reported_at, new Date(T0).toISOString());
    assert.equal(created.first_started_at, null);
    assert.equal(created.events.length, 1);
    assert.equal(created.events[0].from_status, null);
    assert.equal(created.events[0].to_status, 'OPEN');
    assert.equal(created.durations.active_wrench, false);
    assert.equal(svc.listActivity()[0].type, 'WORK_ORDER_CREATED');

    // Validation / uniqueness of active breakdowns
    expectAppError(() => svc.createWorkOrder(USERS.arun, { asset_id: 'M05', description: 'Second M05 breakdown' }), 409, 'ACTIVE_BREAKDOWN_EXISTS', (error) => {
      assert.equal(error.details.existing_wo_id, 'WO-401');
    });
    expectAppError(() => svc.createWorkOrder(USERS.arun, { asset_id: 'NOPE', description: 'Bad asset' }), 404, 'ASSET_NOT_FOUND');
    expectAppError(() => svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: '   ' }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: 'x', needed_spare_id: 'SP-FILT-10U' }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: 'x', needed_qty: 1 }), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: 'x', type: 'OTHER' }), 400, 'VALIDATION_ERROR');

    // Another running asset can get its own breakdown.
    const otherWo = svc.createWorkOrder(USERS.arun, { asset_id: 'M07', description: 'Grinder wheel vibration' });
    assert.equal(otherWo.id, 'WO-403');
    assert.equal(otherWo.status, 'OPEN');

    // Role gate on transitions
    expectAppError(() => svc.transitionWorkOrder(USERS.priya, 'WO-402', 'IN_PROGRESS'), 403, 'FORBIDDEN');
    expectAppError(() => svc.transitionWorkOrder(USERS.mohan, 'WO-402', 'IN_PROGRESS'), 403, 'FORBIDDEN');

    // OPEN cannot jump to RESOLVED / CLOSED / WAITING_FOR_PARTS
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', 'RESOLVED'), 409, 'INVALID_TRANSITION', (error) => {
      assert.deepEqual(error.details.allowed, ['IN_PROGRESS']);
      assert.equal(error.details.from, 'OPEN');
    });
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', 'CLOSED'), 409, 'INVALID_TRANSITION');
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', 'WAITING_FOR_PARTS'), 409, 'INVALID_TRANSITION');
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', 'BOGUS'), 400, 'VALIDATION_ERROR');
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-999', 'IN_PROGRESS'), 404, 'WORK_ORDER_NOT_FOUND');

    clock.advance(5 * MIN); // 02:50
    let wo = svc.transitionWorkOrder(USERS.arun, 'WO-402', 'IN_PROGRESS');
    assert.equal(wo.first_started_at, new Date(T0 + 5 * MIN).toISOString());
    assert.equal(wo.durations.wrench_ms, 0);
    assert.equal(wo.durations.total_ms, 5 * MIN);
    assert.equal(wo.durations.other_ms, 5 * MIN);
    assert.equal(wo.durations.active_wrench, true);

    clock.advance(10 * MIN); // 03:00
    wo = svc.transitionWorkOrder(USERS.arun, 'WO-402', 'WAITING_FOR_PARTS', 'No free filter in crib');
    assert.equal(wo.status, 'WAITING_FOR_PARTS');
    assert.equal(wo.durations.wrench_ms, 10 * MIN);
    assert.equal(wo.durations.wait_ms, 0);
    assert.equal(wo.durations.total_ms, 15 * MIN);
    assert.equal(wo.durations.other_ms, 5 * MIN);
    assert.equal(wo.durations.active_wait, true);
    assert.equal(wo.events.at(-1).note, 'No free filter in crib');

    clock.advance(20 * MIN); // 03:20
    const firstIssue = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 1 });
    assert.equal(firstIssue.preemptions.length, 0);
    assert.equal(firstIssue.purchase_requisition_created, null);
    assert.equal(firstIssue.spare.on_hand, 5);
    assert.equal(firstIssue.spare.reserved, 1);
    assert.equal(firstIssue.spare.available, 4);
    wo = firstIssue.work_order;
    assert.equal(wo.status, 'IN_PROGRESS');
    assert.equal(wo.first_started_at, new Date(T0 + 5 * MIN).toISOString(), 'first_started_at must not be overwritten on resume');
    assert.equal(wo.durations.wait_ms, 20 * MIN);
    assert.equal(wo.durations.wrench_ms, 10 * MIN);
    assert.equal(wo.durations.total_ms, 35 * MIN);
    assert.equal(wo.durations.other_ms, 5 * MIN);
    assert.equal(wo.durations.active_wrench, true);
    assert.equal(wo.needed_satisfied, false);
    assert.equal(wo.events.at(-1).from_status, 'WAITING_FOR_PARTS');
    assert.equal(wo.events.at(-1).to_status, 'IN_PROGRESS');

    // Second filter crosses the FILT reorder point (5 -> 3) and raises exactly one PR.
    const secondIssue = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 1 });
    assert.equal(secondIssue.spare.on_hand, 4);
    assert.equal(secondIssue.spare.reserved, 1);
    assert.equal(secondIssue.spare.available, 3);
    assert.ok(secondIssue.purchase_requisition_created);
    assert.equal(secondIssue.purchase_requisition_created.id, 'PR-1004');
    assert.equal(secondIssue.purchase_requisition_created.spare_id, 'SP-FILT-10U');
    assert.equal(secondIssue.purchase_requisition_created.qty_requested, 1);
    assert.equal(secondIssue.purchase_requisition_created.trigger_available, 3);
    assert.equal(secondIssue.work_order.needed_satisfied, true);
    assert.equal(secondIssue.work_order.status, 'IN_PROGRESS');

    clock.advance(15 * MIN); // 03:35
    wo = svc.transitionWorkOrder(USERS.arun, 'WO-402', 'RESOLVED');
    assert.equal(wo.status, 'RESOLVED');
    assert.equal(wo.resolved_at, new Date(T0 + 50 * MIN).toISOString());
    assert.equal(wo.durations.total_ms, 50 * MIN);
    assert.equal(wo.durations.wrench_ms, 25 * MIN);
    assert.equal(wo.durations.wait_ms, 20 * MIN);
    assert.equal(wo.durations.other_ms, 5 * MIN);
    assert.equal(wo.durations.active_wrench, false);
    assert.equal(wo.durations.active_wait, false);

    // RESOLVED can only go to CLOSED.
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', 'IN_PROGRESS'), 409, 'INVALID_TRANSITION', (error) => {
      assert.deepEqual(error.details.allowed, ['CLOSED']);
    });
    expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', 'WAITING_FOR_PARTS'), 409, 'INVALID_TRANSITION');

    clock.advance(7 * MIN); // 03:42
    wo = svc.transitionWorkOrder(USERS.arun, 'WO-402', 'CLOSED');
    assert.equal(wo.status, 'CLOSED');
    assert.equal(wo.closed_at, new Date(T0 + 57 * MIN).toISOString());
    assert.equal(wo.durations.total_ms, 50 * MIN, 'closing admin tail is not repair time');
    assert.equal(wo.durations.wrench_ms, 25 * MIN);
    assert.equal(wo.durations.wait_ms, 20 * MIN);
    assert.equal(wo.durations.other_ms, 5 * MIN);
    for (const target of ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'RESOLVED', 'CLOSED']) {
      expectAppError(() => svc.transitionWorkOrder(USERS.arun, 'WO-402', target), 409, 'INVALID_TRANSITION');
    }

    // Issuing to an OPEN WO consumes stock but does not start wrench time.
    clock.advance(1 * MIN);
    const openIssue = svc.issueSpare(USERS.arun, 'WO-403', { spare_id: 'SP-COOL-20L', qty: 1 });
    assert.equal(openIssue.work_order.status, 'OPEN');
    assert.equal(openIssue.work_order.first_started_at, null);
    assert.equal(openIssue.work_order.events.length, 1);
    assert.equal(openIssue.work_order.consumptions.length, 1);
    assert.deepEqual([openIssue.spare.on_hand, openIssue.spare.reserved, openIssue.spare.available], [0, 0, 0]);
    assert.equal(openIssue.purchase_requisition_created, null, 'SP-COOL-20L already has its initial PR');
  } finally {
    db.close();
  }
});

// ---------------------------------------------------------------------------
// Purchase requisitions: exactly once per low-stock episode
// ---------------------------------------------------------------------------

test('PR dedupe: crossing the reorder threshold on SP-FILT-10U creates one PR, and repeated issues do not spam more', () => {
  const { db, clock, svc } = setup();
  try {
    svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: 'Filter leak on M01' }); // WO-402
    svc.createWorkOrder(USERS.arun, { asset_id: 'M09', description: 'Filter leak on M09' }); // WO-403
    clock.advance(1 * MIN);

    const first = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 2 });
    assert.equal(first.preemptions.length, 0, 'free stock covers the request; PM-M07 reservation untouched');
    assert.ok(first.purchase_requisition_created);
    const pr = first.purchase_requisition_created;
    assert.equal(pr.id, 'PR-1004');
    assert.equal(pr.spare_id, 'SP-FILT-10U');
    assert.equal(pr.status, 'OPEN');
    assert.equal(pr.qty_requested, 1);
    assert.equal(pr.trigger_available, 3);
    assert.equal(pr.unit_cost, 1450);
    assert.equal(pr.total_cost, 1450);
    assert.deepEqual([first.spare.on_hand, first.spare.reserved, first.spare.available], [4, 1, 3]);

    // Event-free read: Mohan and Manager each got exactly one LOW_STOCK_PR notification for PR-1004.
    assert.equal(svc.listNotifications('u_mohan').unread_count, 4);
    assert.equal(svc.listNotifications('u_manager').unread_count, 4);
    const prNotifMohan = svc.listNotifications('u_mohan').notifications.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1004');
    assert.equal(prNotifMohan.length, 1);
    assert.match(prNotifMohan[0].body, /SP-FILT-10U/);
    assert.equal(svc.listActivity()[0].type, 'PR_CREATED');
    assert.match(svc.listActivity()[0].message, /PR-1004/);

    // More consumption while still at/below the reorder point: no duplicate PR.
    const second = svc.issueSpare(USERS.arun, 'WO-403', { spare_id: 'SP-FILT-10U', qty: 2 });
    assert.equal(second.purchase_requisition_created, null);
    assert.deepEqual([second.spare.on_hand, second.spare.reserved, second.spare.available], [2, 1, 1]);

    const third = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 1 });
    assert.equal(third.purchase_requisition_created, null);
    assert.deepEqual([third.spare.on_hand, third.spare.reserved, third.spare.available], [1, 1, 0]);
    assert.equal(third.spare.low_stock_alerted, true);
    assert.equal(svc.listSpares().find((s) => s.id === 'SP-FILT-10U').active_pr_id, 'PR-1004');

    const filtPrs = svc.listPurchaseRequisitions().filter((p) => p.spare_id === 'SP-FILT-10U');
    assert.equal(filtPrs.length, 1);
    assert.equal(filtPrs[0].id, 'PR-1004');
    assert.equal(svc.listPurchaseRequisitions().length, 4);
    assert.equal(svc.listNotifications('u_mohan').notifications.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1004').length, 1);
    assert.equal(svc.listActivity().filter((a) => a.type === 'PR_CREATED' && /PR-1004/.test(a.message)).length, 1);
    for (const row of svc.listSpares()) {
      assert.ok(row.on_hand >= 0 && row.reserved >= 0 && row.available >= 0);
      assert.equal(row.reserved_from_reservations, row.reserved);
    }
  } finally {
    db.close();
  }
});

test('PR lifecycle: approve -> receive restores stock and resets the episode; next stock decrease raises a new PR', () => {
  const { db, clock, svc } = setup();
  try {
    svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: 'Filter leak on M01' }); // WO-402
    svc.createWorkOrder(USERS.arun, { asset_id: 'M09', description: 'Filter leak on M09' }); // WO-403
    clock.advance(1 * MIN);

    const first = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 2 });
    assert.equal(first.purchase_requisition_created.id, 'PR-1004');
    assert.deepEqual([first.spare.on_hand, first.spare.reserved, first.spare.available], [4, 1, 3]);

    // Only the approver can approve; wrong role rejected without side effects.
    expectAppError(() => svc.approvePr(USERS.arun, 'PR-1004'), 403, 'FORBIDDEN');
    expectAppError(() => svc.receivePr(USERS.mohan, 'PR-1004'), 409, 'INVALID_PR_STATE', (error) => {
      assert.match(error.message, /only APPROVED/);
    });
    assert.equal(svc.listPurchaseRequisitions().find((p) => p.id === 'PR-1004').status, 'OPEN');

    clock.advance(2 * MIN);
    const approved = svc.approvePr(USERS.manager, 'PR-1004', 'Urgent — line risk');
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.decided_by, 'u_manager');
    assert.equal(approved.decided_at, new Date(T0 + 3 * MIN).toISOString());
    assert.equal(approved.note, 'Urgent — line risk');
    // Approval must not touch stock or clear the latch.
    let filt = spareBy(db, 'SP-FILT-10U');
    assert.deepEqual([filt.on_hand, filt.reserved, filt.available, filt.low_stock_alerted], [4, 1, 3, 1]);
    expectAppError(() => svc.approvePr(USERS.manager, 'PR-1004'), 409, 'INVALID_PR_STATE');
    expectAppError(() => svc.rejectPr(USERS.manager, 'PR-1004'), 409, 'INVALID_PR_STATE');
    assert.equal(svc.listNotifications('u_mohan').notifications.filter((n) => n.type === 'PR_APPROVED' && n.entity_id === 'PR-1004').length, 1);

    // Only the storekeeper can receive; manager is rejected by role.
    expectAppError(() => svc.receivePr(USERS.manager, 'PR-1004'), 403, 'FORBIDDEN');
    clock.advance(5 * MIN);
    const received = svc.receivePr(USERS.mohan, 'PR-1004');
    assert.equal(received.purchase_requisition.status, 'RECEIVED');
    assert.equal(received.purchase_requisition.qty_received, 1);
    assert.equal(received.purchase_requisition.received_by, 'u_mohan');
    assert.equal(received.purchase_requisition.received_at, new Date(T0 + 8 * MIN).toISOString());
    assert.deepEqual([received.spare.on_hand, received.spare.reserved, received.spare.available, received.spare.low_stock_alerted], [5, 1, 4, false]);
    expectAppError(() => svc.receivePr(USERS.mohan, 'PR-1004'), 409, 'INVALID_PR_STATE');
    assert.equal(svc.listPurchaseRequisitions().length, 4, 'receipt must not auto-create another PR');

    // Now free stock is 4 (> reorder 3). The next decrease to 3 starts a new episode -> one new PR.
    clock.advance(1 * MIN);
    const next = svc.issueSpare(USERS.arun, 'WO-403', { spare_id: 'SP-FILT-10U', qty: 1 });
    assert.deepEqual([next.spare.on_hand, next.spare.reserved, next.spare.available, next.spare.low_stock_alerted], [4, 1, 3, true]);
    assert.ok(next.purchase_requisition_created);
    assert.equal(next.purchase_requisition_created.id, 'PR-1005');
    assert.equal(next.purchase_requisition_created.qty_requested, 1);
    assert.equal(next.purchase_requisition_created.trigger_available, 3);
    const filtPrs = svc.listPurchaseRequisitions().filter((p) => p.spare_id === 'SP-FILT-10U');
    assert.deepEqual(filtPrs.map((p) => [p.id, p.status]), [['PR-1005', 'OPEN'], ['PR-1004', 'RECEIVED']]);
    assert.equal(svc.listPurchaseRequisitions().length, 5);
    assert.equal(svc.listPurchaseRequisitions().filter((p) => ['OPEN', 'APPROVED'].includes(p.status) && p.spare_id === 'SP-FILT-10U').length, 1);
  } finally {
    db.close();
  }
});

test('PR rejection clears the latch without raising immediately; a later decrease raises exactly one replacement PR', () => {
  const { db, clock, svc } = setup();
  try {
    svc.createWorkOrder(USERS.arun, { asset_id: 'M09', description: 'Filter leak on M09' }); // WO-402
    clock.advance(1 * MIN);
    const first = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 2 });
    assert.equal(first.purchase_requisition_created.id, 'PR-1004');

    const rejected = svc.rejectPr(USERS.manager, 'PR-1004', 'Use existing stock first');
    assert.equal(rejected.status, 'REJECTED');
    assert.equal(rejected.decided_by, 'u_manager');
    const filtAfterReject = spareBy(db, 'SP-FILT-10U');
    assert.deepEqual([filtAfterReject.on_hand, filtAfterReject.reserved, filtAfterReject.available, filtAfterReject.low_stock_alerted], [4, 1, 3, 0]);
    assert.equal(svc.listPurchaseRequisitions().length, 4, 'rejection alone does not create a replacement PR');
    expectAppError(() => svc.rejectPr(USERS.manager, 'PR-1004'), 409, 'INVALID_PR_STATE');
    expectAppError(() => svc.approvePr(USERS.manager, 'PR-1004'), 409, 'INVALID_PR_STATE');
    assert.equal(svc.listNotifications('u_mohan').notifications.filter((n) => n.type === 'PR_REJECTED' && n.entity_id === 'PR-1004').length, 1);

    const next = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 1 });
    assert.equal(next.spare.available, 2);
    assert.ok(next.purchase_requisition_created);
    assert.equal(next.purchase_requisition_created.id, 'PR-1005');
    assert.equal(next.purchase_requisition_created.qty_requested, 1);
    assert.equal(next.purchase_requisition_created.trigger_available, 2);
    const filtPrs = svc.listPurchaseRequisitions().filter((p) => p.spare_id === 'SP-FILT-10U');
    assert.deepEqual(filtPrs.map((p) => [p.id, p.status]), [['PR-1005', 'OPEN'], ['PR-1004', 'REJECTED']]);
    assert.equal(svc.listPurchaseRequisitions().length, 5);
  } finally {
    db.close();
  }
});

test('PR check runs inside a preempting issue too (preempt PM-M07 and raise one PR in the same transaction)', () => {
  const { db, clock, svc } = setup();
  try {
    svc.createWorkOrder(USERS.arun, { asset_id: 'M01', description: 'Filter leak' }); // WO-402
    clock.advance(1 * MIN);
    const first = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 3 });
    assert.equal(first.purchase_requisition_created.id, 'PR-1004');
    assert.deepEqual([first.spare.on_hand, first.spare.reserved, first.spare.available], [3, 1, 2]);

    // Reject PR-1004 so the latch clears while free stock is still below reorder.
    svc.rejectPr(USERS.manager, 'PR-1004');
    assert.equal(spareBy(db, 'SP-FILT-10U').low_stock_alerted, 0);

    clock.advance(2 * MIN);
    // Need 3; only 2 free, so 1 comes from PM-M07's reservation. Free stock lands at 0 -> new PR.
    const second = svc.issueSpare(USERS.arun, 'WO-402', { spare_id: 'SP-FILT-10U', qty: 3, allow_preempt: true });
    assert.equal(second.preemptions.length, 1);
    assert.deepEqual(second.preemptions.map((p) => [p.pm_id, p.pm_asset_id, p.qty]), [['PM-M07', 'M07', 1]]);
    const filt = spareBy(db, 'SP-FILT-10U');
    assert.deepEqual([filt.on_hand, filt.reserved, filt.available, filt.low_stock_alerted], [0, 0, 0, 1]);
    const wo = second.work_order;
    assert.deepEqual(
      [wo.consumptions[0].qty, wo.consumptions[0].free_qty, wo.consumptions[0].preempted_qty, wo.consumptions[0].total_cost],
      [3, 2, 1, 4350]
    );
    assert.ok(second.purchase_requisition_created);
    assert.equal(second.purchase_requisition_created.id, 'PR-1005');
    assert.equal(second.purchase_requisition_created.spare_id, 'SP-FILT-10U');
    assert.equal(second.purchase_requisition_created.qty_requested, 3);
    assert.equal(second.purchase_requisition_created.trigger_available, 0);

    const pms = Object.fromEntries(svc.listPmSchedules().map((p) => [p.id, p]));
    assert.equal(pms['PM-M07'].status, 'AT_RISK');
    assert.equal(pms['PM-M07'].reserved_qty, 0);
    assert.equal(pms['PM-M07'].preemptions[0].work_order_id, 'WO-402');
    assert.equal(svc.listNotifications('u_priya').notifications.filter((n) => n.type === 'PM_AT_RISK').length, 1);
    const mohan = svc.listNotifications('u_mohan').notifications;
    assert.equal(mohan.filter((n) => n.type === 'PM_AT_RISK' && n.entity_id === 'WO-402').length, 1);
    assert.equal(mohan.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1005').length, 1);
    assert.equal(svc.listNotifications('u_manager').notifications.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1005').length, 1);
    assert.equal(svc.listActivity()[0].type, 'PR_CREATED');
    assert.match(svc.listActivity()[0].message, /PR-1005/);
    for (const row of svc.listSpares()) {
      assert.equal(row.reserved_from_reservations, row.reserved);
      assert.ok(row.on_hand >= 0 && row.reserved >= 0 && row.available >= 0);
    }
  } finally {
    db.close();
  }
});

// ---------------------------------------------------------------------------
// Small pure helper sanity
// ---------------------------------------------------------------------------

test('approved Option A: AT_RISK PM stays flagged after PR receipt; notification does not promise re-reservation', () => {
  const { db, clock, svc } = setup();
  try {
    clock.advance(1 * MIN);
    svc.issueSpare(USERS.arun, 'WO-401', { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true });
    const priyaNotif = svc.listNotifications('u_priya').notifications[0];
    assert.match(priyaNotif.body, /does not automatically re-reserve this PM/);
    assert.doesNotMatch(priyaNotif.body, /Re-reserve or raise/i);

    svc.approvePr(USERS.manager, 'PR-1001');
    const received = svc.receivePr(USERS.mohan, 'PR-1001');
    assert.deepEqual(
      [received.spare.on_hand, received.spare.reserved, received.spare.available],
      [6, 2, 4],
      'receiving the bearing PR restores free stock'
    );

    const pmM09 = svc.listPmSchedules().find((p) => p.id === 'PM-M09');
    assert.equal(pmM09.status, 'AT_RISK', 'replenishment must not silently clear the risk flag');
    assert.equal(pmM09.reserved_qty, 0);
    assert.equal(pmM09.shortfall, 1);
    assert.match(pmM09.risk_reason, /WO-401/);

    const brg = svc.listSpares().find((s) => s.id === 'SP-BRG-6205');
    assert.deepEqual(brg.active_reservations.map((r) => [r.pm_id, r.qty]), [['PM-M01', 2]]);
    assert.equal(brg.reserved_from_reservations, brg.reserved);
  } finally {
    db.close();
  }
});

test('computeDurations sums multiple wait/resume cycles and ongoing intervals correctly', () => {
  const events = [
    { to_status: 'OPEN', at: '2026-11-10T00:00:00.000Z' },
    { to_status: 'IN_PROGRESS', at: '2026-11-10T00:10:00.000Z' },
    { to_status: 'WAITING_FOR_PARTS', at: '2026-11-10T00:30:00.000Z' },
    { to_status: 'IN_PROGRESS', at: '2026-11-10T01:00:00.000Z' },
    { to_status: 'WAITING_FOR_PARTS', at: '2026-11-10T01:15:00.000Z' },
    { to_status: 'IN_PROGRESS', at: '2026-11-10T01:45:00.000Z' },
  ];
  const wo = { status: 'IN_PROGRESS', reported_at: '2026-11-10T00:00:00.000Z', resolved_at: null };
  const now = Date.parse('2026-11-10T02:15:00.000Z');
  const durations = computeDurations(wo, events, now);
  assert.equal(durations.wrench_ms, 20 * MIN + 15 * MIN + 30 * MIN); // 65m
  assert.equal(durations.wait_ms, 30 * MIN + 30 * MIN); // 60m
  assert.equal(durations.total_ms, 135 * MIN);
  assert.equal(durations.other_ms, 10 * MIN);
  assert.equal(durations.wrench_ms + durations.wait_ms + durations.other_ms, durations.total_ms);
  assert.equal(durations.active_wrench, true);
  assert.equal(durations.active_wait, false);
});
