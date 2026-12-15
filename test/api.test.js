import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN, PINS, T0, USERS, api, expectApiError, loginAs, startTestApp } from './helpers.js';

test('static app, health, PIN login, session cookie, /me and logout', async () => {
  const ctx = await startTestApp();
  try {
    const health = await api(ctx.base, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.now, new Date(T0).toISOString());
    assert.equal(health.data.clock_mode, 'test');

    const html = await fetch(`${ctx.base}/`);
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-type'), /text\/html/);
    assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
    const body = await html.text();
    assert.match(body, /Unit-2 Maintenance Desk/);
    assert.match(body, /login-view/);
    const css = await fetch(`${ctx.base}/styles.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.ok((await css.text()).length > 200);
    const js = await fetch(`${ctx.base}/app.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);

    const unauth = await api(ctx.base, 'GET', '/api/assets');
    expectApiError(unauth, 401, 'UNAUTHENTICATED');
    const unauthMe = await api(ctx.base, 'GET', '/api/auth/me');
    expectApiError(unauthMe, 401, 'UNAUTHENTICATED');
    const badPin = await api(ctx.base, 'POST', '/api/auth/login', { body: { pin: '0000' } });
    expectApiError(badPin, 401, 'INVALID_PIN');
    const malformedPin = await api(ctx.base, 'POST', '/api/auth/login', { body: { pin: '12' } });
    expectApiError(malformedPin, 401, 'INVALID_PIN');

    const expected = {
      arun: ['u_arun', 'Arun', 'technician'],
      priya: ['u_priya', 'Priya', 'reliability_eng'],
      mohan: ['u_mohan', 'Mohan', 'storekeeper'],
      manager: ['u_manager', 'Plant Manager', 'approver'],
    };
    for (const [key, [id, name, role]] of Object.entries(expected)) {
      const login = await loginAs(ctx.base, PINS[key]);
      assert.deepEqual(login.user, { id, name, role });
      assert.match(login.setCookie, /HttpOnly/);
      assert.match(login.setCookie, /SameSite=Lax/);
      assert.match(login.setCookie, /Path=\//);
      assert.match(login.setCookie, /Max-Age=43200/);
      assert.match(login.setCookie, /^q6_session=[a-f0-9]{64};/);
      const me = await api(ctx.base, 'GET', '/api/auth/me', { cookie: login.cookie });
      assert.equal(me.status, 200);
      assert.deepEqual(me.data.user, { id, name, role });
      assert.equal(me.data.now, new Date(T0).toISOString());
    }

    const arun = await loginAs(ctx.base, PINS.arun);
    const logout = await api(ctx.base, 'POST', '/api/auth/logout', { cookie: arun.cookie });
    assert.equal(logout.status, 200);
    assert.equal(logout.data.ok, true);
    assert.match(logout.setCookies[0], /Max-Age=0/);
    const afterLogout = await api(ctx.base, 'GET', '/api/auth/me', { cookie: arun.cookie });
    expectApiError(afterLogout, 401, 'UNAUTHENTICATED');
    const assetsAfterLogout = await api(ctx.base, 'GET', '/api/assets', { cookie: arun.cookie });
    expectApiError(assetsAfterLogout, 401, 'UNAUTHENTICATED');

    const notFound = await api(ctx.base, 'GET', '/api/nope');
    expectApiError(notFound, 401, 'UNAUTHENTICATED'); // unauthenticated before route lookup
    const authedNotFound = await api(ctx.base, 'GET', '/api/nope', { cookie: (await loginAs(ctx.base, PINS.arun)).cookie });
    expectApiError(authedNotFound, 404, 'NOT_FOUND');
    const badJsonRes = await fetch(`${ctx.base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json',
    });
    assert.equal(badJsonRes.status, 400);
    assert.equal((await badJsonRes.json()).error.code, 'INVALID_JSON');
    const wrongTypeRes = await fetch(`${ctx.base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'pin=1111',
    });
    assert.equal(wrongTypeRes.status, 415);
    assert.equal((await wrongTypeRes.json()).error.code, 'UNSUPPORTED_MEDIA_TYPE');
  } finally {
    await ctx.close();
  }
});

test('server-side role gates reject forbidden actions without side effects', async () => {
  const ctx = await startTestApp();
  try {
    const arun = await loginAs(ctx.base, PINS.arun);
    const priya = await loginAs(ctx.base, PINS.priya);
    const mohan = await loginAs(ctx.base, PINS.mohan);
    const manager = await loginAs(ctx.base, PINS.manager);

    // Storekeeper cannot create work orders; reliability engineer can.
    const mohanCreate = await api(ctx.base, 'POST', '/api/work-orders', {
      cookie: mohan.cookie, body: { asset_id: 'M01', description: 'Not allowed' },
    });
    expectApiError(mohanCreate, 403, 'FORBIDDEN');
    const priyaCreate = await api(ctx.base, 'POST', '/api/work-orders', {
      cookie: priya.cookie, body: { asset_id: 'M01', description: 'Reported by reliability engineer' },
    });
    assert.equal(priyaCreate.status, 201);
    assert.equal(priyaCreate.data.work_order.id, 'WO-402');
    assert.equal(priyaCreate.data.work_order.status, 'OPEN');

    // Only technician moves status.
    for (const actor of [priya, mohan, manager]) {
      const res = await api(ctx.base, 'POST', '/api/work-orders/WO-402/transition', {
        cookie: actor.cookie, body: { to_status: 'IN_PROGRESS' },
      });
      expectApiError(res, 403, 'FORBIDDEN');
    }
    const arunStart = await api(ctx.base, 'POST', '/api/work-orders/WO-402/transition', {
      cookie: arun.cookie, body: { to_status: 'IN_PROGRESS' },
    });
    assert.equal(arunStart.status, 200);
    assert.equal(arunStart.data.work_order.status, 'IN_PROGRESS');

    // Only technician or storekeeper may issue spares; preemption attempt by Priya must change nothing.
    const priyaIssue = await api(ctx.base, 'POST', '/api/work-orders/WO-401/issue-spare', {
      cookie: priya.cookie, body: { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true },
    });
    expectApiError(priyaIssue, 403, 'FORBIDDEN');
    const pmsAfterDeniedIssue = await api(ctx.base, 'GET', '/api/pm-schedules', { cookie: priya.cookie });
    assert.equal(pmsAfterDeniedIssue.data.pm_schedules.find((p) => p.id === 'PM-M09').status, 'SCHEDULED');
    const sparesAfterDeniedIssue = await api(ctx.base, 'GET', '/api/spares', { cookie: arun.cookie });
    const brg = sparesAfterDeniedIssue.data.spares.find((s) => s.id === 'SP-BRG-6205');
    assert.deepEqual([brg.on_hand, brg.reserved, brg.available], [3, 3, 0]);

    // Only approver decides PRs; only storekeeper receives.
    for (const actor of [arun, priya, mohan]) {
      const res = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/approve', { cookie: actor.cookie });
      expectApiError(res, 403, 'FORBIDDEN');
    }
    const managerReceiveOpen = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/receive', { cookie: manager.cookie });
    expectApiError(managerReceiveOpen, 403, 'FORBIDDEN');
    const arunReceiveOpen = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/receive', { cookie: arun.cookie });
    expectApiError(arunReceiveOpen, 403, 'FORBIDDEN');
    const approved = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/approve', { cookie: manager.cookie });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.purchase_requisition.status, 'APPROVED');
    assert.equal(approved.data.purchase_requisition.decided_by, 'u_manager');
    const managerReceiveApproved = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/receive', { cookie: manager.cookie });
    expectApiError(managerReceiveApproved, 403, 'FORBIDDEN');

    // Notification ownership: Priya cannot read Mohan's notification.
    const mohanNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: mohan.cookie });
    // 3 seeded LOW_STOCK_PR alerts + 1 PR_APPROVED notification from the approval above.
    assert.equal(mohanNotifs.data.unread_count, 4);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'PR_APPROVED' && n.entity_id === 'PR-1001').length, 1);
    const mohanNotificationId = mohanNotifs.data.notifications[0].id;
    const priyaSteal = await api(ctx.base, 'POST', `/api/notifications/${mohanNotificationId}/read`, { cookie: priya.cookie });
    expectApiError(priyaSteal, 404, 'NOTIFICATION_NOT_FOUND');
    const mohanRead = await api(ctx.base, 'POST', `/api/notifications/${mohanNotificationId}/read`, { cookie: mohan.cookie });
    assert.equal(mohanRead.status, 200);
    assert.ok(mohanRead.data.notification.read_at);
    assert.equal(mohanRead.data.unread_count, 3);
    const readAll = await api(ctx.base, 'POST', '/api/notifications/read-all', { cookie: mohan.cookie });
    assert.equal(readAll.status, 200);
    assert.equal(readAll.data.updated, 3);
    assert.equal(readAll.data.unread_count, 0);
  } finally {
    await ctx.close();
  }
});

test('demo flow over HTTP: preview, issue with preemption, notifications, resume, resolve and metrics update', async () => {
  const ctx = await startTestApp();
  try {
    const arun = await loginAs(ctx.base, PINS.arun);
    const priya = await loginAs(ctx.base, PINS.priya);
    const mohan = await loginAs(ctx.base, PINS.mohan);

    const previewOff = await api(ctx.base, 'GET', '/api/issue-preview?work_order_id=WO-401&spare_id=SP-BRG-6205&qty=1&allow_preempt=false', { cookie: arun.cookie });
    assert.equal(previewOff.status, 200);
    assert.equal(previewOff.data.preview.can_fulfil, false);
    assert.equal(previewOff.data.preview.reason, 'PREEMPTION_NOT_ENABLED');

    const previewOn = await api(ctx.base, 'GET', '/api/issue-preview?work_order_id=WO-401&spare_id=SP-BRG-6205&qty=1&allow_preempt=true', { cookie: arun.cookie });
    assert.equal(previewOn.status, 200);
    assert.equal(previewOn.data.preview.can_fulfil, true);
    assert.equal(previewOn.data.preview.preemptions[0].pm_id, 'PM-M09');
    assert.deepEqual(previewOn.data.preview.projected, { on_hand: 2, reserved: 2, available: 0 });
    const badPreview = await api(ctx.base, 'GET', '/api/issue-preview?work_order_id=WO-401&spare_id=SP-BRG-6205&qty=abc', { cookie: arun.cookie });
    expectApiError(badPreview, 400, 'VALIDATION_ERROR');

    // No consent -> 409, and preview alone changed nothing.
    const denied = await api(ctx.base, 'POST', '/api/work-orders/WO-401/issue-spare', {
      cookie: arun.cookie, body: { spare_id: 'SP-BRG-6205', qty: 1 },
    });
    expectApiError(denied, 409, 'PREEMPTION_NOT_ENABLED');
    assert.equal(denied.data.error.details.available, 0);

    ctx.clock.advance(1 * MIN); // 02:46
    const issued = await api(ctx.base, 'POST', '/api/work-orders/WO-401/issue-spare', {
      cookie: arun.cookie, body: { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true },
    });
    assert.equal(issued.status, 201);
    assert.equal(issued.data.work_order.id, 'WO-401');
    assert.equal(issued.data.work_order.status, 'IN_PROGRESS');
    assert.equal(issued.data.work_order.needed_satisfied, true);
    assert.deepEqual(issued.data.preemptions.map((p) => [p.pm_id, p.pm_asset_id, p.qty]), [['PM-M09', 'M09', 1]]);
    assert.equal(issued.data.purchase_requisition_created, null);
    assert.deepEqual([issued.data.spare.on_hand, issued.data.spare.reserved, issued.data.spare.available], [2, 2, 0]);

    const pms = await api(ctx.base, 'GET', '/api/pm-schedules', { cookie: priya.cookie });
    const pmById = Object.fromEntries(pms.data.pm_schedules.map((p) => [p.id, p]));
    assert.equal(pmById['PM-M09'].status, 'AT_RISK');
    assert.equal(pmById['PM-M09'].reserved_qty, 0);
    assert.equal(pmById['PM-M01'].status, 'SCHEDULED');
    assert.equal(pmById['PM-M01'].reserved_qty, 2);

    // Priya and Mohan are notified; Priya can mark it read.
    const priyaNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: priya.cookie });
    assert.equal(priyaNotifs.data.unread_count, 1);
    const pNotif = priyaNotifs.data.notifications[0];
    assert.equal(pNotif.type, 'PM_AT_RISK');
    assert.match(pNotif.title, /WO-401/);
    assert.match(pNotif.body, /PM-M09/);
    assert.match(pNotif.body, /lost 1 × SP-BRG-6205/);
    const mohanNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: mohan.cookie });
    assert.equal(mohanNotifs.data.unread_count, 4);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'PM_AT_RISK').length, 1);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'LOW_STOCK_PR').length, 3);
    const read = await api(ctx.base, 'POST', `/api/notifications/${pNotif.id}/read`, { cookie: priya.cookie });
    assert.equal(read.status, 200);
    assert.equal(read.data.unread_count, 0);

    // Resolve 30 minutes after the repair starts, then close 5 minutes later.
    ctx.clock.advance(30 * MIN); // 03:16
    const resolved = await api(ctx.base, 'POST', '/api/work-orders/WO-401/transition', {
      cookie: arun.cookie, body: { to_status: 'RESOLVED', note: 'Bearing replaced; spindle run-in OK' },
    });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.data.work_order.status, 'RESOLVED');
    assert.equal(resolved.data.work_order.durations.total_ms, 61 * MIN);
    assert.equal(resolved.data.work_order.durations.wrench_ms, 30 * MIN);
    assert.equal(resolved.data.work_order.durations.wait_ms, 16 * MIN);
    assert.equal(resolved.data.work_order.durations.other_ms, 15 * MIN);

    ctx.clock.advance(5 * MIN); // 03:21
    const closed = await api(ctx.base, 'POST', '/api/work-orders/WO-401/transition', {
      cookie: arun.cookie, body: { to_status: 'CLOSED' },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.data.work_order.status, 'CLOSED');
    assert.equal(closed.data.work_order.closed_at, new Date(T0 + 36 * MIN).toISOString());
    const zoomedClosed = await api(ctx.base, 'POST', '/api/work-orders/WO-401/transition', {
      cookie: arun.cookie, body: { to_status: 'RESOLVED' },
    });
    expectApiError(zoomedClosed, 409, 'INVALID_TRANSITION');

    const metricsRes = await api(ctx.base, 'GET', '/api/metrics', { cookie: priya.cookie });
    assert.equal(metricsRes.status, 200);
    const metrics = metricsRes.data.metrics;
    const m05 = metrics.assets.find((a) => a.asset_id === 'M05');
    assert.equal(m05.resolved_breakdown_count, 2);
    assert.equal(m05.mttr_ms, 7680000);
    assert.equal(m05.avg_wrench_ms, 6300000);
    assert.equal(m05.avg_wait_ms, 480000);
    assert.equal(m05.avg_other_ms, 900000);
    assert.equal(m05.mtbf_ms, 314100000);
    assert.equal(metrics.plant.resolved_breakdown_count, 3);
    assert.equal(metrics.plant.mttr_ms, 8720000);
    assert.deepEqual(metrics.plant.included_wo_ids, ['WO-398', 'WO-400', 'WO-401']);
    assert.deepEqual(metrics.plant.excluded_from_mttr.map((x) => x.wo_id), ['WO-399']);

    // New WO on M05 is allowed now that WO-401 is closed.
    const newM05 = await api(ctx.base, 'POST', '/api/work-orders', {
      cookie: arun.cookie, body: { asset_id: 'M05', description: 'Fresh breakdown after closure' },
    });
    assert.equal(newM05.status, 201);
    assert.equal(newM05.data.work_order.id, 'WO-402');
  } finally {
    await ctx.close();
  }
});

test('parallel contention for the last free unit: exactly one WO succeeds, stock never goes negative', async () => {
  const ctx = await startTestApp();
  try {
    const arun = await loginAs(ctx.base, PINS.arun);
    for (const asset of ['M01', 'M09']) {
      const created = await api(ctx.base, 'POST', '/api/work-orders', {
        cookie: arun.cookie, body: { asset_id: asset, description: `Needs coolant — ${asset}` },
      });
      assert.equal(created.status, 201);
    }

    const [a, b] = await Promise.all([
      api(ctx.base, 'POST', '/api/work-orders/WO-402/issue-spare', {
        cookie: arun.cookie, body: { spare_id: 'SP-COOL-20L', qty: 1, allow_preempt: false },
      }),
      api(ctx.base, 'POST', '/api/work-orders/WO-403/issue-spare', {
        cookie: arun.cookie, body: { spare_id: 'SP-COOL-20L', qty: 1, allow_preempt: false },
      }),
    ]);

    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    const winner = a.status === 201 ? a : b;
    const loser = a.status === 409 ? a : b;
    assert.equal(winner.data.spare.on_hand, 0);
    assert.equal(winner.data.spare.reserved, 0);
    assert.equal(winner.data.spare.available, 0);
    assert.equal(loser.data.error.code, 'PREEMPTION_NOT_ENABLED');
    assert.equal(loser.data.error.details.available, 0);
    assert.equal(loser.data.error.details.remaining_shortfall, 1);

    const spares = await api(ctx.base, 'GET', '/api/spares', { cookie: arun.cookie });
    const cool = spares.data.spares.find((s) => s.id === 'SP-COOL-20L');
    assert.deepEqual([cool.on_hand, cool.reserved, cool.available], [0, 0, 0]);
    assert.equal(cool.active_pr_id, 'PR-1003');
    assert.equal(cool.low_stock, true);
    for (const s of spares.data.spares) {
      assert.ok(s.on_hand >= 0 && s.reserved >= 0 && s.available >= 0);
      assert.equal(s.available, s.on_hand - s.reserved);
      assert.equal(s.reserved_from_reservations, s.reserved);
    }

    const prs = await api(ctx.base, 'GET', '/api/purchase-requisitions', { cookie: arun.cookie });
    assert.equal(prs.data.purchase_requisitions.length, 3, 'existing PR-1003 prevents a duplicate despite latch race');
    const consumptionCount = ctx.app.db
      .prepare("SELECT COUNT(*) AS n FROM spare_consumptions WHERE spare_id = 'SP-COOL-20L'")
      .get().n;
    assert.equal(consumptionCount, 1);

    // Loser WO has no consumption; winner has exactly one.
    const w1 = await api(ctx.base, 'GET', '/api/work-orders/WO-402', { cookie: arun.cookie });
    const w2 = await api(ctx.base, 'GET', '/api/work-orders/WO-403', { cookie: arun.cookie });
    const counts = [w1.data.work_order.consumptions.length, w2.data.work_order.consumptions.length].sort();
    assert.deepEqual(counts, [0, 1]);
    assert.equal(w1.data.work_order.status, 'OPEN', 'issuing to an OPEN WO must not start it');
    assert.equal(w2.data.work_order.status, 'OPEN');
  } finally {
    await ctx.close();
  }
});

test('parallel SP-FILT-10U issues across the reorder threshold create exactly one PR and one alert per recipient', async () => {
  const ctx = await startTestApp();
  try {
    const arun = await loginAs(ctx.base, PINS.arun);
    for (const asset of ['M01', 'M09', 'M07']) {
      const created = await api(ctx.base, 'POST', '/api/work-orders', {
        cookie: arun.cookie, body: { asset_id: asset, description: `Filter issue — ${asset}` },
      });
      assert.equal(created.status, 201);
    }

    // Free filters: 5. Reorder point: 3. Three parallel demands of 2 each:
    // first 5->3 (crosses threshold), second 3->1, third fails for lack of free stock.
    const results = await Promise.all(['WO-402', 'WO-403', 'WO-404'].map((woId) =>
      api(ctx.base, 'POST', `/api/work-orders/${woId}/issue-spare`, {
        cookie: arun.cookie, body: { spare_id: 'SP-FILT-10U', qty: 2, allow_preempt: false },
      })
    ));

    assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 409]);
    const successes = results.filter((r) => r.status === 201);
    const failure = results.find((r) => r.status === 409);
    assert.ok(['INSUFFICIENT_STOCK', 'PREEMPTION_NOT_ENABLED'].includes(failure.data.error.code));
    assert.equal(failure.data.error.details.remaining_shortfall, 1);

    const createdPrs = successes.map((r) => r.data.purchase_requisition_created).filter(Boolean);
    assert.equal(createdPrs.length, 1);
    assert.equal(createdPrs[0].id, 'PR-1004');
    assert.equal(createdPrs[0].spare_id, 'SP-FILT-10U');
    assert.equal(createdPrs[0].qty_requested, 1);
    assert.equal(createdPrs[0].trigger_available, 3);
    assert.equal(createdPrs[0].status, 'OPEN');

    const spares = await api(ctx.base, 'GET', '/api/spares', { cookie: arun.cookie });
    const filt = spares.data.spares.find((s) => s.id === 'SP-FILT-10U');
    assert.deepEqual([filt.on_hand, filt.reserved, filt.available], [2, 1, 1]);
    assert.equal(filt.reserved_from_reservations, 1);
    assert.equal(filt.low_stock, true);
    assert.equal(filt.low_stock_alerted, true);
    assert.equal(filt.active_pr_id, 'PR-1004');

    const prs = await api(ctx.base, 'GET', '/api/purchase-requisitions', { cookie: arun.cookie });
    assert.equal(prs.data.purchase_requisitions.length, 4);
    const filtPrs = prs.data.purchase_requisitions.filter((p) => p.spare_id === 'SP-FILT-10U');
    assert.equal(filtPrs.length, 1);
    assert.equal(filtPrs[0].id, 'PR-1004');

    const mohan = await loginAs(ctx.base, PINS.mohan);
    const manager = await loginAs(ctx.base, PINS.manager);
    const priya = await loginAs(ctx.base, PINS.priya);
    const mohanNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: mohan.cookie });
    const managerNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: manager.cookie });
    assert.equal(mohanNotifs.data.unread_count, 4); // 3 initial + 1 new
    assert.equal(managerNotifs.data.unread_count, 4);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1004').length, 1);
    assert.equal(managerNotifs.data.notifications.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1004').length, 1);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'PM_AT_RISK').length, 0);
    const priyaNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: priya.cookie });
    assert.equal(priyaNotifs.data.unread_count, 0, 'no preemption happened; PM-M07 reservation stayed intact');

    const pms = await api(ctx.base, 'GET', '/api/pm-schedules', { cookie: arun.cookie });
    assert.equal(pms.data.pm_schedules.find((p) => p.id === 'PM-M07').status, 'SCHEDULED');
    assert.equal(pms.data.pm_schedules.find((p) => p.id === 'PM-M07').reserved_qty, 1);
    const prCreatedActivities = ctx.app.db
      .prepare("SELECT COUNT(*) AS n FROM activity_log WHERE type = 'PR_CREATED' AND message LIKE '%PR-1004%'")
      .get().n;
    assert.equal(prCreatedActivities, 1);
    const prNotifications = ctx.app.db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'LOW_STOCK_PR' AND entity_id = 'PR-1004'")
      .get().n;
    assert.equal(prNotifications, 2); // one for Mohan, one for Plant Manager
  } finally {
    await ctx.close();
  }
});

test('HTTP PR approval + receipt restores stock, then a free-stock emergency issue raises one new PR without preempting', async () => {
  const ctx = await startTestApp();
  try {
    const arun = await loginAs(ctx.base, PINS.arun);
    const mohan = await loginAs(ctx.base, PINS.mohan);
    const manager = await loginAs(ctx.base, PINS.manager);

    const approved = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/approve', {
      cookie: manager.cookie, body: { note: 'Approved for 2 AM critical spares' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.purchase_requisition.status, 'APPROVED');
    assert.equal(approved.data.purchase_requisition.note, 'Approved for 2 AM critical spares');
    const beforeReceipt = await api(ctx.base, 'GET', '/api/spares', { cookie: arun.cookie });
    assert.deepEqual(
      ['on_hand', 'reserved', 'available'].map((k) => beforeReceipt.data.spares.find((s) => s.id === 'SP-BRG-6205')[k]),
      [3, 3, 0]
    );

    const doubleApprove = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/approve', { cookie: manager.cookie });
    expectApiError(doubleApprove, 409, 'INVALID_PR_STATE');
    const earlyReceive = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1002/receive', { cookie: mohan.cookie });
    expectApiError(earlyReceive, 409, 'INVALID_PR_STATE');

    ctx.clock.advance(10 * MIN);
    const received = await api(ctx.base, 'POST', '/api/purchase-requisitions/PR-1001/receive', { cookie: mohan.cookie });
    assert.equal(received.status, 200);
    assert.equal(received.data.purchase_requisition.status, 'RECEIVED');
    assert.equal(received.data.purchase_requisition.qty_received, 4);
    assert.equal(received.data.purchase_requisition.received_by, 'u_mohan');
    assert.equal(received.data.purchase_requisition.received_at, new Date(T0 + 10 * MIN).toISOString());
    assert.deepEqual(
      [received.data.spare.on_hand, received.data.spare.reserved, received.data.spare.available, received.data.spare.low_stock_alerted],
      [7, 3, 4, false]
    );

    const sparesAfterReceipt = await api(ctx.base, 'GET', '/api/spares', { cookie: arun.cookie });
    const brgAfterReceipt = sparesAfterReceipt.data.spares.find((s) => s.id === 'SP-BRG-6205');
    assert.equal(brgAfterReceipt.active_pr_id, null);
    assert.equal(sparesAfterReceipt.data.purchase_requisitions, undefined);

    // With 4 free bearings, WO-401 no longer needs to preempt anyone.
    ctx.clock.advance(1 * MIN);
    const issued = await api(ctx.base, 'POST', '/api/work-orders/WO-401/issue-spare', {
      cookie: arun.cookie, body: { spare_id: 'SP-BRG-6205', qty: 1, allow_preempt: true },
    });
    assert.equal(issued.status, 201);
    assert.equal(issued.data.preemptions.length, 0);
    assert.equal(issued.data.work_order.status, 'IN_PROGRESS');
    assert.deepEqual([issued.data.spare.on_hand, issued.data.spare.reserved, issued.data.spare.available], [6, 3, 3]);
    assert.ok(issued.data.purchase_requisition_created, 'free stock 3 <= reorder 4 starts a new episode after receipt reset its latch');
    assert.equal(issued.data.purchase_requisition_created.id, 'PR-1004');
    assert.equal(issued.data.purchase_requisition_created.qty_requested, 1);
    assert.equal(issued.data.purchase_requisition_created.trigger_available, 3);
    assert.equal(issued.data.purchase_requisition_created.status, 'OPEN');

    const pms = await api(ctx.base, 'GET', '/api/pm-schedules', { cookie: arun.cookie });
    assert.equal(pms.data.pm_schedules.find((p) => p.id === 'PM-M09').status, 'SCHEDULED');
    assert.equal(pms.data.pm_schedules.find((p) => p.id === 'PM-M01').status, 'SCHEDULED');

    const priya = await loginAs(ctx.base, PINS.priya);
    const priyaNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: priya.cookie });
    assert.equal(priyaNotifs.data.unread_count, 0, 'no PM was hurt, so Priya gets no AT_RISK alert');
    const mohanNotifs = await api(ctx.base, 'GET', '/api/notifications', { cookie: mohan.cookie });
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'PR_APPROVED' && n.entity_id === 'PR-1001').length, 1);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'LOW_STOCK_PR' && n.entity_id === 'PR-1004').length, 1);
    assert.equal(mohanNotifs.data.notifications.filter((n) => n.type === 'PM_AT_RISK').length, 0, 'no preemption happened in this flow');
  } finally {
    await ctx.close();
  }
});
