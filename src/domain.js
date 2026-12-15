import { randomUUID } from 'node:crypto';
import { AppError } from './errors.js';
import { insertActivity, insertNotification, nextSeq, withTx } from './db.js';

export const WORK_ORDER_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'RESOLVED', 'CLOSED'];
export const WORK_ORDER_TYPES = ['BREAKDOWN', 'PM'];

export const TRANSITIONS = {
  OPEN: ['IN_PROGRESS'],
  IN_PROGRESS: ['WAITING_FOR_PARTS', 'RESOLVED'],
  WAITING_FOR_PARTS: ['IN_PROGRESS'],
  RESOLVED: ['CLOSED'],
  CLOSED: [],
};

const ACTIVE_WO_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_PARTS'];
const RESOLVED_WO_STATUSES = ['RESOLVED', 'CLOSED'];
const MAX_QTY = 10000;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Human-readable IST timestamp for notification / activity text. */
export function formatIst(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const d = new Date(date.getTime() + IST_OFFSET_MS);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = MONTHS[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dd} ${mon} ${yyyy}, ${hh}:${mm} IST`;
}

function meanRounded(values) {
  if (!values.length) return null;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function msToHours(ms) {
  return ms == null ? null : Number((ms / 3600000).toFixed(2));
}

function requireRole(actor, allowedRoles, actionLabel) {
  if (!actor || !actor.id || !actor.role) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
  }
  if (!allowedRoles.includes(actor.role)) {
    throw new AppError(403, 'FORBIDDEN', `Your role (${actor.role}) is not allowed to ${actionLabel}.`);
  }
}

function parseQty(value, fieldName = 'qty') {
  let parsed = value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) parsed = Number(value.trim());
  if (typeof parsed !== 'number' || !Number.isInteger(parsed) || parsed < 1 || parsed > MAX_QTY) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} must be an integer between 1 and ${MAX_QTY}.`);
  }
  return parsed;
}

function parseRequiredString(value, fieldName, { max = 500 } = {}) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} is required.`);
  }
  const trimmed = value.trim();
  if (!trimmed) throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} is required.`);
  if (trimmed.length > max) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} must be at most ${max} characters.`);
  }
  return trimmed;
}

function parseOptionalNote(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new AppError(400, 'VALIDATION_ERROR', 'note must be a string.');
  const trimmed = value.trim();
  if (trimmed.length > 300) throw new AppError(400, 'VALIDATION_ERROR', 'note must be at most 300 characters.');
  return trimmed || null;
}

/**
 * Durations from append-only status events.
 * - wrench_ms: total time spent in IN_PROGRESS
 * - wait_ms: total time spent in WAITING_FOR_PARTS
 * - total_ms: reported_at -> resolved_at (or now while unresolved)
 * - other_ms: total minus wrench minus wait (triage / admin / pre-start delay)
 * Events must be ordered by (at, id).
 */
export function computeDurations(wo, events, nowMs) {
  let wrenchMs = 0;
  let waitMs = 0;

  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event.to_status !== 'IN_PROGRESS' && event.to_status !== 'WAITING_FOR_PARTS') continue;

    const start = Date.parse(event.at);
    let end = null;
    if (i + 1 < events.length) {
      end = Date.parse(events[i + 1].at);
    } else if (wo.status === event.to_status) {
      end = nowMs;
    }
    if (end === null || Number.isNaN(start) || Number.isNaN(end)) continue;

    const duration = Math.max(0, end - start);
    if (event.to_status === 'IN_PROGRESS') wrenchMs += duration;
    else waitMs += duration;
  }

  const endMs = wo.resolved_at ? Date.parse(wo.resolved_at) : nowMs;
  const totalMs = Math.max(0, endMs - Date.parse(wo.reported_at));
  const otherMs = Math.max(0, totalMs - wrenchMs - waitMs);

  return {
    total_ms: Math.round(totalMs),
    wrench_ms: Math.round(wrenchMs),
    wait_ms: Math.round(waitMs),
    other_ms: Math.round(otherMs),
    active_wrench: wo.status === 'IN_PROGRESS',
    active_wait: wo.status === 'WAITING_FOR_PARTS',
  };
}

export class MaintenanceService {
  constructor(db, clock = () => new Date()) {
    this.db = db;
    if (typeof clock === 'function') this._now = clock;
    else if (clock && typeof clock.now === 'function') this._now = () => clock.now();
    else this._now = () => new Date();
  }

  _nowDate() {
    const date = new Date(this._now());
    if (Number.isNaN(date.getTime())) throw new Error('Clock returned an invalid date');
    return date;
  }

  nowIso() {
    return this._nowDate().toISOString();
  }

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  _spareRow(id) {
    return this.db.prepare('SELECT * FROM spares WHERE id = ?').get(id) ?? null;
  }

  listAssets() {
    const assets = this.db.prepare('SELECT * FROM assets ORDER BY id ASC').all();
    const openStmt = this.db.prepare(
      `SELECT id, status FROM work_orders
       WHERE asset_id = ? AND type = 'BREAKDOWN' AND status NOT IN ('RESOLVED','CLOSED')
       ORDER BY reported_at DESC, id DESC LIMIT 1`
    );
    return assets.map((asset) => {
      const open = openStmt.get(asset.id);
      return {
        ...asset,
        status: open ? 'BREAKDOWN' : 'RUNNING',
        active_breakdown_wo_id: open ? open.id : null,
        active_breakdown_status: open ? open.status : null,
      };
    });
  }

  listPmSchedules() {
    const nowIso = this.nowIso();
    const rows = this.db.prepare(
      `SELECT p.id, p.asset_id, p.due_at, p.spare_id, p.qty_required, p.status, p.risk_reason, p.created_at,
              a.name AS asset_name, a.cell AS asset_cell, a.criticality, a.criticality_rank,
              s.description AS spare_description, s.on_hand, s.reserved, s.available, s.reorder_point, s.unit_cost,
              (SELECT COALESCE(SUM(r.qty), 0) FROM reservations r WHERE r.pm_id = p.id AND r.status = 'ACTIVE') AS reserved_qty,
              (SELECT COALESCE(SUM(r.qty_preempted), 0) FROM reservations r WHERE r.pm_id = p.id) AS preempted_qty
       FROM pm_schedules p
       JOIN assets a ON a.id = p.asset_id
       JOIN spares s ON s.id = p.spare_id
       ORDER BY p.due_at ASC, p.id ASC`
    ).all();

    const preemptionsStmt = this.db.prepare(
      `SELECT id, reservation_id, pm_id, spare_id, work_order_id, consumption_id, qty, created_at
       FROM preemptions WHERE pm_id = ? ORDER BY created_at DESC, id DESC`
    );

    return rows.map((row) => {
      const shortfall = Math.max(row.qty_required - row.reserved_qty, 0);
      return {
        ...row,
        shortfall,
        coverage_ratio: row.qty_required > 0 ? row.reserved_qty / row.qty_required : 0,
        overdue: row.status !== 'COMPLETED' && row.due_at <= nowIso,
        preemptions: preemptionsStmt.all(row.id),
      };
    });
  }

  listSpares() {
    const spares = this.db.prepare('SELECT * FROM spares ORDER BY id ASC').all();
    const reservationsStmt = this.db.prepare(
      `SELECT r.id, r.pm_id, r.qty, r.original_qty, r.qty_preempted, r.status AS reservation_status,
              p.asset_id, p.due_at, p.qty_required, p.status AS pm_status,
              a.name AS asset_name, a.cell AS asset_cell
       FROM reservations r
       JOIN pm_schedules p ON p.id = r.pm_id
       JOIN assets a ON a.id = p.asset_id
       WHERE r.spare_id = ? AND r.status = 'ACTIVE'
       ORDER BY p.due_at ASC, r.id ASC`
    );
    const activePrStmt = this.db.prepare(
      "SELECT id FROM purchase_requisitions WHERE spare_id = ? AND status IN ('OPEN','APPROVED') ORDER BY created_at ASC LIMIT 1"
    );

    return spares.map((spare) => {
      const activeReservations = reservationsStmt.all(spare.id);
      const reservedFromReservations = activeReservations.reduce((sum, r) => sum + r.qty, 0);
      const activePr = activePrStmt.get(spare.id);
      return {
        ...spare,
        low_stock: spare.available <= spare.reorder_point,
        low_stock_alerted: Boolean(spare.low_stock_alerted),
        active_reservations: activeReservations,
        reserved_from_reservations: reservedFromReservations,
        reservations_consistent: reservedFromReservations === spare.reserved,
        active_pr_id: activePr ? activePr.id : null,
      };
    });
  }

  _eventsFor(woId) {
    return this.db.prepare(
      'SELECT id, wo_id, from_status, to_status, at, actor_id, note FROM work_order_events WHERE wo_id = ? ORDER BY at ASC, id ASC'
    ).all(woId);
  }

  _hydrateWorkOrder(row, nowIso, { detail = false } = {}) {
    const events = this._eventsFor(row.id);
    const durations = computeDurations(row, events, Date.parse(nowIso));
    const base = {
      ...row,
      durations,
      needed_satisfied: row.needed_spare_id ? row.needed_issued_qty >= row.needed_qty : null,
    };
    if (!detail) return base;

    const consumptionStmt = this.db.prepare(
      `SELECT c.id, c.wo_id, c.spare_id, c.qty, c.free_qty, c.preempted_qty, c.unit_cost, c.total_cost,
              c.consumed_at, c.consumed_by, s.description AS spare_description, u.name AS consumed_by_name
       FROM spare_consumptions c
       JOIN spares s ON s.id = c.spare_id
       LEFT JOIN users u ON u.id = c.consumed_by
       WHERE c.wo_id = ?
       ORDER BY c.consumed_at DESC, c.id DESC`
    );
    const preemptionStmt = this.db.prepare(
      `SELECT pr.id, pr.pm_id, pr.spare_id, pr.work_order_id, pr.qty, pr.created_at,
              p.asset_id AS pm_asset_id, a.name AS pm_asset_name, p.due_at AS pm_due_at,
              p.qty_required AS pm_qty_required, p.status AS pm_status, p.risk_reason AS pm_risk_reason
       FROM preemptions pr
       JOIN pm_schedules p ON p.id = pr.pm_id
       JOIN assets a ON a.id = p.asset_id
       WHERE pr.consumption_id = ?
       ORDER BY pr.created_at ASC, pr.id ASC`
    );
    const consumptions = consumptionStmt.all(row.id).map((consumption) => ({
      ...consumption,
      preemptions: preemptionStmt.all(consumption.id),
    }));

    return { ...base, events, consumptions };
  }

  _workOrderQuery() {
    return `SELECT w.id, w.asset_id, w.type, w.status, w.description, w.reported_at, w.first_started_at,
                   w.resolved_at, w.closed_at, w.needed_spare_id, w.needed_qty, w.created_by,
                   a.name AS asset_name, a.cell AS asset_cell, a.criticality, a.criticality_rank,
                   s.description AS needed_spare_description,
                   (SELECT COALESCE(SUM(c.qty), 0) FROM spare_consumptions c
                    WHERE c.wo_id = w.id AND c.spare_id = w.needed_spare_id) AS needed_issued_qty
            FROM work_orders w
            JOIN assets a ON a.id = w.asset_id
            LEFT JOIN spares s ON s.id = w.needed_spare_id`;
  }

  listWorkOrders() {
    const nowIso = this.nowIso();
    const rows = this.db.prepare(`${this._workOrderQuery()} ORDER BY w.reported_at DESC, w.id DESC`).all();
    return rows.map((row) => this._hydrateWorkOrder(row, nowIso));
  }

  getWorkOrder(id) {
    const row = this.db.prepare(`${this._workOrderQuery()} WHERE w.id = ?`).get(id);
    if (!row) throw new AppError(404, 'WORK_ORDER_NOT_FOUND', `Work order ${id} was not found.`);
    return this._hydrateWorkOrder(row, this.nowIso(), { detail: true });
  }

  _prQuery() {
    return `SELECT pr.id, pr.spare_id, pr.qty_requested, pr.qty_received, pr.unit_cost, pr.status,
                   pr.trigger_available, pr.note, pr.created_at, pr.updated_at, pr.decided_by, pr.decided_at,
                   pr.received_by, pr.received_at,
                   s.description AS spare_description, s.on_hand, s.reserved, s.available, s.reorder_point,
                   d.name AS decided_by_name, rc.name AS received_by_name
            FROM purchase_requisitions pr
            JOIN spares s ON s.id = pr.spare_id
            LEFT JOIN users d ON d.id = pr.decided_by
            LEFT JOIN users rc ON rc.id = pr.received_by`;
  }

  _getPr(id) {
    const row = this.db.prepare(`${this._prQuery()} WHERE pr.id = ?`).get(id);
    return row ? { ...row, total_cost: row.qty_requested * row.unit_cost } : null;
  }

  listPurchaseRequisitions() {
    return this.db
      .prepare(`${this._prQuery()} ORDER BY pr.created_at DESC, pr.id DESC`)
      .all()
      .map((row) => ({ ...row, total_cost: row.qty_requested * row.unit_cost }));
  }

  listActivity(limit = 25) {
    let n = Number(limit);
    if (!Number.isInteger(n) || n < 1) n = 25;
    n = Math.min(n, 100);
    return this.db
      .prepare('SELECT id, at, actor_id, actor_label, type, message, entity_type, entity_id FROM activity_log ORDER BY id DESC LIMIT ?')
      .all(n);
  }

  listNotifications(userId) {
    const notifications = this.db
      .prepare(
        `SELECT id, user_id, type, title, body, entity_type, entity_id, created_at, read_at
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC`
      )
      .all(userId);
    const unreadCount = notifications.reduce((sum, n) => sum + (n.read_at ? 0 : 1), 0);
    return { unread_count: unreadCount, notifications };
  }

  // -------------------------------------------------------------------------
  // Reliability metrics
  // -------------------------------------------------------------------------

  getMetrics() {
    const nowIso = this.nowIso();
    const nowMs = Date.parse(nowIso);
    const assets = this.db.prepare('SELECT * FROM assets ORDER BY id ASC').all();
    const allWos = this.db
      .prepare(
        `SELECT id, asset_id, type, status, description, reported_at, first_started_at, resolved_at, closed_at
         FROM work_orders ORDER BY reported_at ASC, id ASC`
      )
      .all();

    const eventsByWo = new Map();
    for (const wo of allWos) eventsByWo.set(wo.id, this._eventsFor(wo.id));

    const perAsset = [];
    const plantIncluded = [];
    const plantExcludedFromMttr = [];

    for (const asset of assets) {
      const wos = allWos.filter((wo) => wo.asset_id === asset.id);
      const breakdowns = wos
        .filter((wo) => wo.type === 'BREAKDOWN')
        .sort((a, b) => Date.parse(a.reported_at) - Date.parse(b.reported_at) || a.id.localeCompare(b.id));
      const pms = wos.filter((wo) => wo.type === 'PM');

      const resolved = breakdowns.filter(
        (wo) => RESOLVED_WO_STATUSES.includes(wo.status) && wo.resolved_at && !Number.isNaN(Date.parse(wo.resolved_at))
      );

      const mttrWorkOrders = resolved.map((wo) => {
        const durations = computeDurations(wo, eventsByWo.get(wo.id), nowMs);
        return {
          wo_id: wo.id,
          asset_id: wo.asset_id,
          type: wo.type,
          status: wo.status,
          reported_at: wo.reported_at,
          first_started_at: wo.first_started_at,
          resolved_at: wo.resolved_at,
          closed_at: wo.closed_at,
          total_ms: durations.total_ms,
          wrench_ms: durations.wrench_ms,
          wait_ms: durations.wait_ms,
          other_ms: durations.other_ms,
        };
      });

      const excludedFromMttr = [];
      for (const wo of wos.sort((a, b) => Date.parse(a.reported_at) - Date.parse(b.reported_at) || a.id.localeCompare(b.id))) {
        if (wo.type === 'PM') {
          excludedFromMttr.push({
            wo_id: wo.id, type: wo.type, status: wo.status, reason: 'PLANNED_PM',
            explanation: 'Planned preventive maintenance is excluded from MTTR and MTBF.',
          });
        } else if (!resolved.some((r) => r.id === wo.id)) {
          excludedFromMttr.push({
            wo_id: wo.id, type: wo.type, status: wo.status, reason: 'STILL_OPEN_NO_RESTORE_TIME',
            explanation: 'No resolved_at yet; including it in MTTR would invent a repair duration.',
          });
        }
      }

      const intervals = [];
      for (let i = 1; i < breakdowns.length; i += 1) {
        intervals.push({
          from_wo: breakdowns[i - 1].id,
          to_wo: breakdowns[i].id,
          from_reported_at: breakdowns[i - 1].reported_at,
          to_reported_at: breakdowns[i].reported_at,
          ms: Date.parse(breakdowns[i].reported_at) - Date.parse(breakdowns[i - 1].reported_at),
        });
      }

      const mttrMs = meanRounded(mttrWorkOrders.map((wo) => wo.total_ms));
      const avgWrenchMs = meanRounded(mttrWorkOrders.map((wo) => wo.wrench_ms));
      const avgWaitMs = meanRounded(mttrWorkOrders.map((wo) => wo.wait_ms));
      const avgOtherMs = meanRounded(mttrWorkOrders.map((wo) => wo.other_ms));
      const mtbfMs = meanRounded(intervals.map((interval) => interval.ms));

      perAsset.push({
        asset_id: asset.id,
        asset_name: asset.name,
        cell: asset.cell,
        criticality: asset.criticality,
        criticality_rank: asset.criticality_rank,
        failure_count: breakdowns.length,
        resolved_breakdown_count: mttrWorkOrders.length,
        open_breakdown_wo_ids: breakdowns
          .filter((wo) => ACTIVE_WO_STATUSES.includes(wo.status))
          .map((wo) => wo.id),
        mttr_ms: mttrMs,
        mttr_hours: msToHours(mttrMs),
        avg_wrench_ms: avgWrenchMs,
        avg_wait_ms: avgWaitMs,
        avg_other_ms: avgOtherMs,
        mtbf_ms: mtbfMs,
        mtbf_hours: msToHours(mtbfMs),
        mtbf_status: intervals.length > 0 ? 'OK' : breakdowns.length === 0 ? 'NO_BREAKDOWNS' : 'INSUFFICIENT_DATA',
        intervals,
        mttr_work_orders: mttrWorkOrders,
        excluded_from_mttr: excludedFromMttr,
        mtbf_events: breakdowns.map((wo) => ({
          wo_id: wo.id,
          reported_at: wo.reported_at,
          status: wo.status,
          resolved: RESOLVED_WO_STATUSES.includes(wo.status),
        })),
        excluded_from_mtbf: pms.map((wo) => ({
          wo_id: wo.id, type: wo.type, status: wo.status, reason: 'PLANNED_PM',
          explanation: 'Planned preventive maintenance is excluded from MTTR and MTBF.',
        })),
      });

      plantIncluded.push(...mttrWorkOrders);
      plantExcludedFromMttr.push(...excludedFromMttr);
    }

    const plantMttrMs = meanRounded(plantIncluded.map((wo) => wo.total_ms));
    const plantWrenchMs = meanRounded(plantIncluded.map((wo) => wo.wrench_ms));
    const plantWaitMs = meanRounded(plantIncluded.map((wo) => wo.wait_ms));
    const plantOtherMs = meanRounded(plantIncluded.map((wo) => wo.other_ms));

    return {
      as_of: nowIso,
      definitions: {
        mttr: 'Mean of (resolved_at - reported_at) over RESOLVED/CLOSED BREAKDOWN work orders only. PM work orders and unresolved breakdowns are excluded.',
        wrench_time: 'Total time the work order was in IN_PROGRESS.',
        wait_for_parts: 'Total time the work order was in WAITING_FOR_PARTS.',
        other_time: 'Total repair elapsed minus wrench time minus wait-for-parts time (triage, pre-start delay, admin).',
        mtbf: 'Mean gap between consecutive reported_at timestamps of BREAKDOWN work orders for one asset. PM work orders are excluded; an open breakdown counts as a failure event. Needs at least two breakdowns.',
        plant_mtbf: 'Not averaged across assets; MTBF is reported per asset only.',
      },
      plant: {
        resolved_breakdown_count: plantIncluded.length,
        open_breakdown_count: perAsset.reduce((sum, asset) => sum + asset.open_breakdown_wo_ids.length, 0),
        mttr_ms: plantMttrMs,
        mttr_hours: msToHours(plantMttrMs),
        avg_wrench_ms: plantWrenchMs,
        avg_wait_ms: plantWaitMs,
        avg_other_ms: plantOtherMs,
        mtbf_ms: null,
        included_wo_ids: plantIncluded.map((wo) => wo.wo_id),
        excluded_from_mttr: plantExcludedFromMttr,
        excluded_pm_wo_count: perAsset.reduce((sum, asset) => sum + asset.excluded_from_mtbf.length, 0),
      },
      assets: perAsset,
    };
  }

  // -------------------------------------------------------------------------
  // Work-order commands
  // -------------------------------------------------------------------------

  createWorkOrder(actor, input) {
    requireRole(actor, ['technician', 'reliability_eng'], 'create work orders');
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
    }

    const assetId = parseRequiredString(input.asset_id, 'asset_id', { max: 32 });
    const type = input.type === undefined ? 'BREAKDOWN' : input.type;
    if (!WORK_ORDER_TYPES.includes(type)) {
      throw new AppError(400, 'VALIDATION_ERROR', "type must be 'BREAKDOWN' or 'PM'.");
    }
    const description = parseRequiredString(input.description, 'description', { max: 500 });

    let neededSpareId = null;
    let neededQty = null;
    const rawSpare = input.needed_spare_id;
    const rawQty = input.needed_qty;
    if (rawSpare !== undefined && rawSpare !== null && rawSpare !== '') {
      neededSpareId = parseRequiredString(rawSpare, 'needed_spare_id', { max: 64 });
      if (rawQty === undefined || rawQty === null || rawQty === '') {
        throw new AppError(400, 'VALIDATION_ERROR', 'needed_qty is required when needed_spare_id is provided.');
      }
      neededQty = parseQty(rawQty, 'needed_qty');
    } else if (rawQty !== undefined && rawQty !== null && rawQty !== '') {
      throw new AppError(400, 'VALIDATION_ERROR', 'needed_spare_id is required when needed_qty is provided.');
    }

    const nowIso = this.nowIso();
    let woId;

    withTx(this.db, () => {
      const asset = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(assetId);
      if (!asset) throw new AppError(404, 'ASSET_NOT_FOUND', `Asset ${assetId} was not found.`);

      if (neededSpareId) {
        const spare = this._spareRow(neededSpareId);
        if (!spare) throw new AppError(404, 'SPARE_NOT_FOUND', `Spare ${neededSpareId} was not found.`);
      }

      if (type === 'BREAKDOWN') {
        const existing = this.db
          .prepare(
            "SELECT id, status FROM work_orders WHERE asset_id = ? AND type = 'BREAKDOWN' AND status NOT IN ('RESOLVED','CLOSED') LIMIT 1"
          )
          .get(assetId);
        if (existing) {
          throw new AppError(
            409,
            'ACTIVE_BREAKDOWN_EXISTS',
            `${assetId} already has an active breakdown (${existing.id}). Resolve or close it before reporting another.`,
            { existing_wo_id: existing.id, status: existing.status }
          );
        }
      }

      woId = `WO-${nextSeq(this.db, 'work_order')}`;
      this.db.prepare(
        `INSERT INTO work_orders
           (id, asset_id, type, status, description, reported_at, first_started_at, resolved_at, closed_at,
            needed_spare_id, needed_qty, created_by)
         VALUES (?, ?, ?, 'OPEN', ?, ?, NULL, NULL, NULL, ?, ?, ?)`
      ).run(woId, assetId, type, description, nowIso, neededSpareId, neededQty, actor.id);

      this.db.prepare(
        `INSERT INTO work_order_events (wo_id, from_status, to_status, at, actor_id, note)
         VALUES (?, NULL, 'OPEN', ?, ?, ?)`
      ).run(woId, nowIso, actor.id, type === 'PM' ? 'Preventive maintenance work order created' : 'Breakdown reported');

      insertActivity(this.db, {
        at: nowIso,
        actorId: actor.id,
        actorLabel: actor.name,
        type: 'WORK_ORDER_CREATED',
        message: `${woId} (${type}) reported on ${asset.id} ${asset.name}${neededSpareId ? `; needs ${neededQty} × ${neededSpareId}` : ''}.`,
        entityType: 'work_order',
        entityId: woId,
      });
    });

    return this.getWorkOrder(woId);
  }

  transitionWorkOrder(actor, workOrderId, toStatus, noteValue = null) {
    requireRole(actor, ['technician'], 'change work-order status');
    if (!WORK_ORDER_STATUSES.includes(toStatus)) {
      throw new AppError(400, 'VALIDATION_ERROR', `to_status must be one of: ${WORK_ORDER_STATUSES.join(', ')}.`);
    }
    const note = parseOptionalNote(noteValue);
    const nowIso = this.nowIso();

    withTx(this.db, () => {
      const wo = this.db.prepare('SELECT * FROM work_orders WHERE id = ?').get(workOrderId);
      if (!wo) throw new AppError(404, 'WORK_ORDER_NOT_FOUND', `Work order ${workOrderId} was not found.`);

      const allowed = TRANSITIONS[wo.status] ?? [];
      if (!allowed.includes(toStatus)) {
        throw new AppError(
          409,
          'INVALID_TRANSITION',
          `Cannot move ${wo.id} from ${wo.status} to ${toStatus}. Allowed next: ${allowed.length ? allowed.join(', ') : 'none'}.`,
          { from: wo.status, to: toStatus, allowed }
        );
      }

      const from = wo.status;
      let eventNote = note;
      if (toStatus === 'IN_PROGRESS') {
        this.db
          .prepare("UPDATE work_orders SET status = 'IN_PROGRESS', first_started_at = COALESCE(first_started_at, ?) WHERE id = ?")
          .run(nowIso, wo.id);
        if (!eventNote) eventNote = from === 'OPEN' ? 'Work started' : 'Work resumed';
      } else if (toStatus === 'WAITING_FOR_PARTS') {
        this.db.prepare("UPDATE work_orders SET status = 'WAITING_FOR_PARTS' WHERE id = ?").run(wo.id);
        if (!eventNote) eventNote = 'Paused — waiting for parts';
      } else if (toStatus === 'RESOLVED') {
        this.db.prepare("UPDATE work_orders SET status = 'RESOLVED', resolved_at = ? WHERE id = ?").run(nowIso, wo.id);
        if (!eventNote) eventNote = 'Work completed — machine restored';
      } else if (toStatus === 'CLOSED') {
        this.db.prepare("UPDATE work_orders SET status = 'CLOSED', closed_at = ? WHERE id = ?").run(nowIso, wo.id);
        if (!eventNote) eventNote = 'Work order closed';
      }

      this.db
        .prepare('INSERT INTO work_order_events (wo_id, from_status, to_status, at, actor_id, note) VALUES (?, ?, ?, ?, ?, ?)')
        .run(wo.id, from, toStatus, nowIso, actor.id, eventNote);

      insertActivity(this.db, {
        at: nowIso,
        actorId: actor.id,
        actorLabel: actor.name,
        type: 'WORK_ORDER_STATUS_CHANGED',
        message: `${wo.id}: ${from} -> ${toStatus}.`,
        entityType: 'work_order',
        entityId: wo.id,
      });
    });

    return this.getWorkOrder(workOrderId);
  }

  // -------------------------------------------------------------------------
  // Spare issue / emergency preemption
  // -------------------------------------------------------------------------

  _getOpenWorkOrder(workOrderId) {
    const wo = this.db
      .prepare(
        `SELECT w.*, a.name AS asset_name, a.cell AS asset_cell, a.criticality, a.criticality_rank
         FROM work_orders w JOIN assets a ON a.id = w.asset_id WHERE w.id = ?`
      )
      .get(workOrderId);
    if (!wo) throw new AppError(404, 'WORK_ORDER_NOT_FOUND', `Work order ${workOrderId} was not found.`);
    if (RESOLVED_WO_STATUSES.includes(wo.status)) {
      throw new AppError(409, 'WORK_ORDER_NOT_ACTIVE', `${wo.id} is ${wo.status}; spares cannot be issued to it.`);
    }
    return wo;
  }

  /**
   * Pure planner: decides how many free units are used and which PM
   * reservations would be preempted, without changing anything.
   */
  _planIssue(wo, spare, qty, allowPreempt) {
    const freeQtyUsed = Math.min(qty, spare.available);
    const shortfall = qty - freeQtyUsed;
    const preemptionAllowed = wo.type === 'BREAKDOWN' && allowPreempt === true;
    let remaining = shortfall;
    const preemptions = [];

    if (remaining > 0 && preemptionAllowed) {
      // Latest PM due date first; for equal due dates, less-critical asset first;
      // then lexical asset ID for determinism.
      const candidates = this.db
        .prepare(
          `SELECT r.id AS reservation_id, r.qty AS reserved_qty, r.pm_id,
                  p.asset_id, p.due_at AS pm_due_at, p.qty_required, p.status AS pm_status, p.spare_id,
                  a.name AS asset_name, a.cell AS asset_cell, a.criticality, a.criticality_rank
           FROM reservations r
           JOIN pm_schedules p ON p.id = r.pm_id
           JOIN assets a ON a.id = p.asset_id
           WHERE r.spare_id = ? AND r.status = 'ACTIVE' AND r.qty > 0
             AND p.status IN ('SCHEDULED','AT_RISK')
           ORDER BY p.due_at DESC, a.criticality_rank DESC, p.asset_id ASC, r.id ASC`
        )
        .all(spare.id);

      for (const candidate of candidates) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, candidate.reserved_qty);
        if (take <= 0) continue;
        remaining -= take;
        const reservedAfter = candidate.reserved_qty - take;
        preemptions.push({
          reservation_id: candidate.reservation_id,
          pm_id: candidate.pm_id,
          pm_asset_id: candidate.asset_id,
          pm_asset_name: candidate.asset_name,
          pm_asset_cell: candidate.asset_cell,
          pm_criticality: candidate.criticality,
          pm_criticality_rank: candidate.criticality_rank,
          pm_due_at: candidate.pm_due_at,
          pm_qty_required: candidate.qty_required,
          pm_status_before: candidate.pm_status,
          reserved_before: candidate.reserved_qty,
          take,
          reserved_after: reservedAfter,
          shortfall_after: Math.max(candidate.qty_required - reservedAfter, 0),
          pm_status_after: candidate.qty_required - reservedAfter > 0 ? 'AT_RISK' : candidate.pm_status,
        });
      }
    }

    const preemptedQty = shortfall - remaining;
    const canFulfil = remaining === 0;

    let reason = null;
    if (!canFulfil) {
      if (!preemptionAllowed) {
        reason = wo.type === 'BREAKDOWN' ? 'PREEMPTION_NOT_ENABLED' : 'PREEMPTION_ONLY_FOR_BREAKDOWNS';
      } else {
        reason = 'INSUFFICIENT_TOTAL_STOCK';
      }
    }

    return {
      work_order_id: wo.id,
      work_order_type: wo.type,
      spare_id: spare.id,
      spare_description: spare.description,
      qty,
      on_hand: spare.on_hand,
      reserved_before: spare.reserved,
      available_before: spare.available,
      free_qty_used: freeQtyUsed,
      shortfall,
      preempted_qty: preemptedQty,
      remaining_shortfall: remaining,
      can_fulfil: canFulfil,
      preemption_allowed: wo.type === 'BREAKDOWN',
      allow_preempt: preemptionAllowed,
      reason,
      preemptions,
      projected: canFulfil
        ? {
            on_hand: spare.on_hand - qty,
            reserved: spare.reserved - preemptedQty,
            available: spare.available - freeQtyUsed,
          }
        : null,
      message: canFulfil
        ? null
        : reason === 'INSUFFICIENT_TOTAL_STOCK'
          ? `Only ${spare.available} free + ${preemptedQty} preemptable reserved unit(s) are available for ${spare.id}; ${remaining} more are needed.`
          : `Only ${spare.available} free unit(s) of ${spare.id} are available; ${remaining} more are needed${wo.type === 'BREAKDOWN' ? '. Enable emergency preemption to take reserved PM stock.' : '. PM work orders cannot preempt reserved stock.'}`,
    };
  }

  previewIssue(workOrderId, spareId, qtyValue, allowPreempt = false) {
    if (typeof spareId !== 'string' || !spareId.trim()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'spare_id is required.');
    }
    const qty = parseQty(qtyValue);
    const wo = this._getOpenWorkOrder(workOrderId);
    const spare = this._spareRow(spareId.trim());
    if (!spare) throw new AppError(404, 'SPARE_NOT_FOUND', `Spare ${spareId} was not found.`);
    return this._planIssue(wo, spare, qty, allowPreempt === true);
  }

  _ensureLowStockPr(spareId, nowIso, actor, note) {
    const spare = this._spareRow(spareId);
    if (!spare || spare.low_stock_alerted === 1 || spare.available > spare.reorder_point) return null;

    // Latch the episode first; a concurrent transaction must see it.
    const existingActive = this.db
      .prepare("SELECT id FROM purchase_requisitions WHERE spare_id = ? AND status IN ('OPEN','APPROVED') LIMIT 1")
      .get(spareId);
    this.db.prepare('UPDATE spares SET low_stock_alerted = 1 WHERE id = ?').run(spareId);
    if (existingActive) return null;

    const prId = `PR-${nextSeq(this.db, 'pr')}`;
    const qty = Math.max(spare.reorder_point - spare.available, 1);
    const triggerNote = note || `Auto-raised: free stock ${spare.available} <= reorder point ${spare.reorder_point}`;

    this.db.prepare(
      `INSERT INTO purchase_requisitions
         (id, spare_id, qty_requested, qty_received, unit_cost, status, trigger_available, note, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, 'OPEN', ?, ?, ?, ?)`
    ).run(prId, spareId, qty, spare.unit_cost, spare.available, triggerNote, nowIso, nowIso);

    insertActivity(this.db, {
      at: nowIso,
      actorId: actor?.id ?? null,
      actorLabel: actor?.name ?? 'System',
      type: 'PR_CREATED',
      message: `${prId} auto-raised for ${qty} × ${spareId} (free stock ${spare.available} <= reorder point ${spare.reorder_point}).`,
      entityType: 'purchase_requisition',
      entityId: prId,
    });

    const recipients = this.db
      .prepare("SELECT id FROM users WHERE role IN ('storekeeper','approver') ORDER BY id")
      .all();
    for (const recipient of recipients) {
      insertNotification(this.db, {
        userId: recipient.id,
        type: 'LOW_STOCK_PR',
        title: `Low-stock PR ${prId} — ${spareId}`,
        body: `${spare.description}: free stock ${spare.available} is at/below reorder point ${spare.reorder_point}. Requested ${qty} × ${spareId} at Rs ${spare.unit_cost.toLocaleString('en-IN')} each.`,
        entityType: 'purchase_requisition',
        entityId: prId,
        createdAt: nowIso,
        dedupeKey: `pr:${prId}:created:${recipient.id}`,
      });
    }

    return this._getPr(prId);
  }

  issueSpare(actor, workOrderId, input) {
    requireRole(actor, ['technician', 'storekeeper'], 'issue spares');
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
    }

    const spareId = parseRequiredString(input.spare_id, 'spare_id', { max: 64 });
    const qty = parseQty(input.qty);
    let allowPreempt = false;
    if (input.allow_preempt !== undefined) {
      if (typeof input.allow_preempt !== 'boolean') {
        throw new AppError(400, 'VALIDATION_ERROR', 'allow_preempt must be true or false.');
      }
      allowPreempt = input.allow_preempt;
    }

    const nowIso = this.nowIso();
    let consumptionId = null;
    let createdPr = null;
    let appliedPreemptions = [];

    withTx(this.db, () => {
      const wo = this._getOpenWorkOrder(workOrderId);
      const spare = this._spareRow(spareId);
      if (!spare) throw new AppError(404, 'SPARE_NOT_FOUND', `Spare ${spareId} was not found.`);

      const plan = this._planIssue(wo, spare, qty, allowPreempt);
      if (!plan.can_fulfil) {
        throw new AppError(
          409,
          plan.reason === 'PREEMPTION_NOT_ENABLED' ? 'PREEMPTION_NOT_ENABLED' : 'INSUFFICIENT_STOCK',
          plan.message || `Insufficient stock for ${qty} × ${spareId}.`,
          {
            reason: plan.reason,
            spare_id: spare.id,
            qty,
            available: spare.available,
            reserved: spare.reserved,
            on_hand: spare.on_hand,
            shortfall: plan.shortfall,
            remaining_shortfall: plan.remaining_shortfall,
            preemption_allowed: plan.preemption_allowed,
            preemptions: plan.preemptions,
          }
        );
      }

      consumptionId = randomUUID();
      this.db.prepare(
        `INSERT INTO spare_consumptions
           (id, wo_id, spare_id, qty, free_qty, preempted_qty, unit_cost, total_cost, consumed_at, consumed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        consumptionId, wo.id, spare.id, qty, plan.free_qty_used, plan.preempted_qty,
        spare.unit_cost, qty * spare.unit_cost, nowIso, actor.id
      );

      for (const p of plan.preemptions) {
        const changed = this.db.prepare(
          `UPDATE reservations
           SET qty = qty - ?, qty_preempted = qty_preempted + ?,
               status = CASE WHEN qty - ? = 0 THEN 'PREEMPTED' ELSE 'ACTIVE' END,
               updated_at = ?
           WHERE id = ? AND qty = ? AND status = 'ACTIVE'`
        ).run(p.take, p.take, p.take, nowIso, p.reservation_id, p.reserved_before);
        if (changed.changes !== 1) {
          throw new AppError(409, 'STOCK_CONFLICT', 'A reservation changed while issuing the spare. Please retry.');
        }

        const missing = p.pm_qty_required - p.reserved_after;
        const riskReason = `Missing ${missing} of ${p.pm_qty_required} × ${spare.id} — ${p.take} preempted for emergency ${wo.id} on ${formatIst(nowIso)}`;
        this.db
          .prepare("UPDATE pm_schedules SET status = 'AT_RISK', risk_reason = ? WHERE id = ?")
          .run(riskReason, p.pm_id);

        this.db.prepare(
          `INSERT INTO preemptions
             (id, reservation_id, pm_id, spare_id, work_order_id, consumption_id, qty, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(randomUUID(), p.reservation_id, p.pm_id, spare.id, wo.id, consumptionId, p.take, nowIso);
      }

      const stockChanged = this.db.prepare(
        `UPDATE spares SET on_hand = on_hand - ?, reserved = reserved - ?
         WHERE id = ? AND on_hand >= ? AND reserved >= ?`
      ).run(qty, plan.preempted_qty, spare.id, qty, plan.preempted_qty);
      if (stockChanged.changes !== 1) {
        throw new AppError(409, 'STOCK_CONFLICT', 'Stock changed while issuing the spare. Please retry.');
      }

      appliedPreemptions = plan.preemptions.map((p) => ({
        pm_id: p.pm_id,
        pm_asset_id: p.pm_asset_id,
        pm_asset_name: p.pm_asset_name,
        pm_due_at: p.pm_due_at,
        pm_qty_required: p.pm_qty_required,
        spare_id: spare.id,
        qty: p.take,
        reserved_before: p.reserved_before,
        reserved_after: p.reserved_after,
        shortfall_after: p.shortfall_after,
        pm_status_after: p.pm_status_after,
      }));

      if (appliedPreemptions.length > 0) {
        const lines = appliedPreemptions.map(
          (p) => `${p.pm_asset_id} ${p.pm_asset_name} PM ${p.pm_id} (due ${formatIst(p.pm_due_at)}) lost ${p.qty} × ${spare.id}; reserved coverage is now ${p.reserved_after} of ${p.pm_qty_required}.`
        );
        const title = `PM AT_RISK — emergency preemption for ${wo.id}`;
        const body = `${wo.id} (${wo.asset_id} ${wo.asset_name}) preempted ${plan.preempted_qty} × ${spare.id} ${spare.description} for an emergency breakdown. ${lines.join(' ')} Replenishment (receiving a PR) does not automatically re-reserve this PM; keep the AT_RISK flag visible and plan spare cover manually before the PM is due.`;
        const recipients = this.db
          .prepare("SELECT id FROM users WHERE role IN ('reliability_eng','storekeeper') ORDER BY id")
          .all();
        for (const recipient of recipients) {
          insertNotification(this.db, {
            userId: recipient.id,
            type: 'PM_AT_RISK',
            title,
            body,
            entityType: 'work_order',
            entityId: wo.id,
            createdAt: nowIso,
            dedupeKey: `preempt:${consumptionId}:${recipient.id}`,
          });
        }

        insertActivity(this.db, {
          at: nowIso,
          actorId: actor.id,
          actorLabel: actor.name,
          type: 'EMERGENCY_PREEMPTION',
          message: `${wo.id} issued ${qty} × ${spare.id} via emergency preemption: ${appliedPreemptions.map((p) => `${p.qty} from ${p.pm_id} (${p.pm_asset_id})`).join(', ')}; flagged AT_RISK and notified Priya + Mohan.`,
          entityType: 'work_order',
          entityId: wo.id,
        });
      } else {
        insertActivity(this.db, {
          at: nowIso,
          actorId: actor.id,
          actorLabel: actor.name,
          type: 'SPARE_ISSUED',
          message: `${wo.id} issued ${qty} × ${spare.id} from free stock (no PM reservation affected).`,
          entityType: 'work_order',
          entityId: wo.id,
        });
      }

      if (wo.status === 'WAITING_FOR_PARTS') {
        this.db
          .prepare("UPDATE work_orders SET status = 'IN_PROGRESS' WHERE id = ? AND status = 'WAITING_FOR_PARTS'")
          .run(wo.id);
        this.db.prepare(
          `INSERT INTO work_order_events (wo_id, from_status, to_status, at, actor_id, note)
           VALUES (?, 'WAITING_FOR_PARTS', 'IN_PROGRESS', ?, ?, ?)`
        ).run(wo.id, nowIso, actor.id, `Parts issued (${qty} × ${spare.id}); work resumed`);
      }

      // Same transaction: a stock decrease that reaches the reorder threshold
      // creates exactly one PR per low-stock episode.
      createdPr = this._ensureLowStockPr(
        spare.id,
        nowIso,
        actor,
        `Auto-raised: free stock fell to ${Math.max(spare.available - plan.free_qty_used, 0)} <= reorder point ${spare.reorder_point} after ${wo.id} issued ${qty} × ${spare.id}`
      );
    });

    const spareAfter = this._spareRow(spareId);
    return {
      work_order: this.getWorkOrder(workOrderId),
      spare: {
        ...spareAfter,
        low_stock: spareAfter.available <= spareAfter.reorder_point,
        low_stock_alerted: Boolean(spareAfter.low_stock_alerted),
      },
      preemptions: appliedPreemptions,
      purchase_requisition_created: createdPr,
      consumption_id: consumptionId,
    };
  }

  // -------------------------------------------------------------------------
  // Purchase requisition commands
  // -------------------------------------------------------------------------

  _decidePr(actor, prId, decision, noteValue) {
    requireRole(actor, ['approver'], 'approve or reject purchase requisitions');
    const note = parseOptionalNote(noteValue);
    const nowIso = this.nowIso();
    const newStatus = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';

    withTx(this.db, () => {
      const pr = this.db.prepare('SELECT * FROM purchase_requisitions WHERE id = ?').get(prId);
      if (!pr) throw new AppError(404, 'PR_NOT_FOUND', `Purchase requisition ${prId} was not found.`);
      if (pr.status !== 'OPEN') {
        throw new AppError(409, 'INVALID_PR_STATE', `${pr.id} is ${pr.status}; only OPEN requisitions can be decided.`);
      }

      this.db.prepare(
        `UPDATE purchase_requisitions
         SET status = ?, decided_by = ?, decided_at = ?, updated_at = ?, note = COALESCE(?, note)
         WHERE id = ? AND status = 'OPEN'`
      ).run(newStatus, actor.id, nowIso, nowIso, note, pr.id);

      if (newStatus === 'REJECTED') {
        // End the episode latch without immediately raising another PR. A later
        // stock decrease can start a fresh low-stock episode.
        this.db.prepare('UPDATE spares SET low_stock_alerted = 0 WHERE id = ?').run(pr.spare_id);
      }

      const spare = this._spareRow(pr.spare_id);
      insertActivity(this.db, {
        at: nowIso,
        actorId: actor.id,
        actorLabel: actor.name,
        type: newStatus === 'APPROVED' ? 'PR_APPROVED' : 'PR_REJECTED',
        message: `${pr.id} ${newStatus === 'APPROVED' ? 'approved' : 'rejected'}: ${pr.qty_requested} × ${pr.spare_id} for ${spare?.description ?? pr.spare_id}${note ? ` (${note})` : ''}.`,
        entityType: 'purchase_requisition',
        entityId: pr.id,
      });

      const storekeepers = this.db.prepare("SELECT id FROM users WHERE role = 'storekeeper' ORDER BY id").all();
      for (const recipient of storekeepers) {
        insertNotification(this.db, {
          userId: recipient.id,
          type: newStatus === 'APPROVED' ? 'PR_APPROVED' : 'PR_REJECTED',
          title: `${pr.id} ${newStatus === 'APPROVED' ? 'approved' : 'rejected'} — ${pr.spare_id}`,
          body:
            newStatus === 'APPROVED'
              ? `${pr.id} for ${pr.qty_requested} × ${pr.spare_id} (${spare?.description ?? ''}) was approved by ${actor.name}. Receive the stock when it arrives.`
              : `${pr.id} for ${pr.qty_requested} × ${pr.spare_id} was rejected by ${actor.name}${note ? `: ${note}` : '.'}`,
          entityType: 'purchase_requisition',
          entityId: pr.id,
          createdAt: nowIso,
          dedupeKey: `pr:${pr.id}:${newStatus.toLowerCase()}:${recipient.id}`,
        });
      }
    });

    return this._getPr(prId);
  }

  approvePr(actor, prId, noteValue = null) {
    return this._decidePr(actor, prId, 'APPROVED', noteValue);
  }

  rejectPr(actor, prId, noteValue = null) {
    return this._decidePr(actor, prId, 'REJECTED', noteValue);
  }

  receivePr(actor, prId) {
    requireRole(actor, ['storekeeper'], 'receive purchase requisitions');
    const nowIso = this.nowIso();

    withTx(this.db, () => {
      const pr = this.db.prepare('SELECT * FROM purchase_requisitions WHERE id = ?').get(prId);
      if (!pr) throw new AppError(404, 'PR_NOT_FOUND', `Purchase requisition ${prId} was not found.`);
      if (pr.status !== 'APPROVED') {
        throw new AppError(409, 'INVALID_PR_STATE', `${pr.id} is ${pr.status}; only APPROVED requisitions can be received.`);
      }
      const spare = this._spareRow(pr.spare_id);
      if (!spare) throw new AppError(404, 'SPARE_NOT_FOUND', `Spare ${pr.spare_id} was not found.`);

      const qty = pr.qty_requested;
      this.db.prepare(
        `UPDATE spares
         SET on_hand = on_hand + ?,
             low_stock_alerted = CASE WHEN (on_hand - reserved + ?) >= reorder_point THEN 0 ELSE low_stock_alerted END
         WHERE id = ?`
      ).run(qty, qty, spare.id);

      const updated = this.db.prepare(
        `UPDATE purchase_requisitions
         SET status = 'RECEIVED', qty_received = ?, received_by = ?, received_at = ?, updated_at = ?
         WHERE id = ? AND status = 'APPROVED'`
      ).run(qty, actor.id, nowIso, nowIso, pr.id);
      if (updated.changes !== 1) throw new AppError(409, 'INVALID_PR_STATE', `${pr.id} could not be received.`);

      const fresh = this._spareRow(spare.id);
      insertActivity(this.db, {
        at: nowIso,
        actorId: actor.id,
        actorLabel: actor.name,
        type: 'PR_RECEIVED',
        message: `${pr.id} received: +${qty} × ${spare.id} added to stock (on hand ${fresh.on_hand}, reserved ${fresh.reserved}, free ${fresh.available}).`,
        entityType: 'purchase_requisition',
        entityId: pr.id,
      });
    });

    const purchaseRequisition = this._getPr(prId);
    const spareAfter = this._spareRow(purchaseRequisition.spare_id);
    return {
      purchase_requisition: purchaseRequisition,
      spare: {
        ...spareAfter,
        low_stock: spareAfter.available <= spareAfter.reorder_point,
        low_stock_alerted: Boolean(spareAfter.low_stock_alerted),
      },
    };
  }

  // -------------------------------------------------------------------------
  // Notifications
  // -------------------------------------------------------------------------

  _notificationRow(userId, id) {
    return this.db
      .prepare(
        `SELECT id, user_id, type, title, body, entity_type, entity_id, created_at, read_at
         FROM notifications WHERE id = ? AND user_id = ?`
      )
      .get(id, userId) ?? null;
  }

  markNotificationRead(userId, notificationId) {
    const nowIso = this.nowIso();
    const existing = this._notificationRow(userId, notificationId);
    if (!existing) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    if (!existing.read_at) {
      this.db
        .prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL')
        .run(nowIso, notificationId, userId);
    }
    return this._notificationRow(userId, notificationId);
  }

  markAllNotificationsRead(userId) {
    const nowIso = this.nowIso();
    const result = this.db
      .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
      .run(nowIso, userId);
    return { updated: result.changes };
  }
}
