import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { makePinRecord } from './auth.js';
import { SCENARIO_START_MS } from './clock.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('technician','reliability_eng','storekeeper','approver')),
  salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cell TEXT NOT NULL,
  criticality TEXT NOT NULL CHECK (criticality IN ('Tier-1','Tier-2','Tier-3')),
  criticality_rank INTEGER NOT NULL CHECK (criticality_rank BETWEEN 1 AND 3),
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS spares (
  id TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  on_hand INTEGER NOT NULL CHECK (on_hand >= 0),
  reserved INTEGER NOT NULL CHECK (reserved >= 0),
  available INTEGER GENERATED ALWAYS AS (on_hand - reserved) STORED,
  reorder_point INTEGER NOT NULL CHECK (reorder_point >= 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
  low_stock_alerted INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_alerted IN (0,1)),
  CHECK (reserved <= on_hand)
);

CREATE TABLE IF NOT EXISTS pm_schedules (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  due_at TEXT NOT NULL,
  spare_id TEXT NOT NULL REFERENCES spares(id),
  qty_required INTEGER NOT NULL CHECK (qty_required > 0),
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','AT_RISK','COMPLETED')),
  risk_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  pm_id TEXT NOT NULL REFERENCES pm_schedules(id),
  spare_id TEXT NOT NULL REFERENCES spares(id),
  qty INTEGER NOT NULL CHECK (qty >= 0),
  original_qty INTEGER NOT NULL CHECK (original_qty > 0),
  qty_preempted INTEGER NOT NULL DEFAULT 0 CHECK (qty_preempted >= 0),
  qty_consumed INTEGER NOT NULL DEFAULT 0 CHECK (qty_consumed >= 0),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','PREEMPTED','CONSUMED','RELEASED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (qty + qty_preempted + qty_consumed = original_qty),
  CHECK ((status = 'ACTIVE' AND qty > 0) OR (status <> 'ACTIVE' AND qty = 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_reservation_per_pm
  ON reservations(pm_id, spare_id) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS work_orders (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  type TEXT NOT NULL CHECK (type IN ('BREAKDOWN','PM')),
  status TEXT NOT NULL CHECK (status IN ('OPEN','IN_PROGRESS','WAITING_FOR_PARTS','RESOLVED','CLOSED')),
  description TEXT NOT NULL,
  reported_at TEXT NOT NULL,
  first_started_at TEXT,
  resolved_at TEXT,
  closed_at TEXT,
  needed_spare_id TEXT REFERENCES spares(id),
  needed_qty INTEGER CHECK (needed_qty IS NULL OR needed_qty > 0),
  created_by TEXT REFERENCES users(id),
  CHECK ((needed_spare_id IS NULL AND needed_qty IS NULL) OR (needed_spare_id IS NOT NULL AND needed_qty IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_breakdown_per_asset
  ON work_orders(asset_id) WHERE type = 'BREAKDOWN' AND status NOT IN ('RESOLVED','CLOSED');

CREATE TABLE IF NOT EXISTS work_order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wo_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  at TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id),
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_wo_events_wo ON work_order_events(wo_id, at, id);

CREATE TABLE IF NOT EXISTS spare_consumptions (
  id TEXT PRIMARY KEY,
  wo_id TEXT NOT NULL REFERENCES work_orders(id),
  spare_id TEXT NOT NULL REFERENCES spares(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  free_qty INTEGER NOT NULL CHECK (free_qty >= 0),
  preempted_qty INTEGER NOT NULL CHECK (preempted_qty >= 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
  total_cost INTEGER NOT NULL CHECK (total_cost >= 0),
  consumed_at TEXT NOT NULL,
  consumed_by TEXT NOT NULL REFERENCES users(id),
  CHECK (free_qty + preempted_qty = qty)
);

CREATE TABLE IF NOT EXISTS preemptions (
  id TEXT PRIMARY KEY,
  reservation_id TEXT NOT NULL REFERENCES reservations(id),
  pm_id TEXT NOT NULL REFERENCES pm_schedules(id),
  spare_id TEXT NOT NULL REFERENCES spares(id),
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  consumption_id TEXT NOT NULL REFERENCES spare_consumptions(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preemptions_pm ON preemptions(pm_id);

CREATE TABLE IF NOT EXISTS purchase_requisitions (
  id TEXT PRIMARY KEY,
  spare_id TEXT NOT NULL REFERENCES spares(id),
  qty_requested INTEGER NOT NULL CHECK (qty_requested > 0),
  qty_received INTEGER NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
  status TEXT NOT NULL CHECK (status IN ('OPEN','APPROVED','REJECTED','RECEIVED')),
  trigger_available INTEGER NOT NULL CHECK (trigger_available >= 0),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  decided_by TEXT REFERENCES users(id),
  decided_at TEXT,
  received_by TEXT REFERENCES users(id),
  received_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_pr_per_spare
  ON purchase_requisitions(spare_id) WHERE status IN ('OPEN','APPROVED');

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT,
  dedupe_key TEXT NOT NULL,
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id),
  actor_label TEXT NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT
);
`;

export function toIso(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date value: ${value}`);
  return date.toISOString();
}

export function nextSeq(db, name) {
  const changed = db.prepare('UPDATE sequences SET value = value + 1 WHERE name = ?').run(name);
  if (changed.changes !== 1) throw new Error(`Unknown sequence: ${name}`);
  return db.prepare('SELECT value FROM sequences WHERE name = ?').get(name).value;
}

export function insertActivity(db, { at, actorId = null, actorLabel = 'System', type, message, entityType = null, entityId = null }) {
  db.prepare(
    `INSERT INTO activity_log (at, actor_id, actor_label, type, message, entity_type, entity_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(at, actorId, actorLabel, type, message, entityType, entityId);
}

/**
 * Notification outbox row. INSERT OR IGNORE + UNIQUE(user_id, dedupe_key) makes
 * notification creation idempotent inside the same transaction as the business
 * change (preemption or PR creation).
 */
export function insertNotification(db, { userId, type, title, body, entityType = null, entityId = null, createdAt, dedupeKey }) {
  const result = db.prepare(
    `INSERT OR IGNORE INTO notifications
       (id, user_id, type, title, body, entity_type, entity_id, created_at, read_at, dedupe_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  ).run(randomUUID(), userId, type, title, body, entityType, entityId, createdAt, dedupeKey);
  return result.changes === 1;
}

export function withTx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Preserve the original error if rollback itself fails.
    }
    throw error;
  }
}

export function openDatabase(dbPath, { realNow = Date.now } = {}) {
  let db;
  try {
    if (dbPath !== ':memory:') {
      mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
      db = new DatabaseSync(dbPath);
    } else {
      db = new DatabaseSync(':memory:');
    }

    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
    db.exec(SCHEMA);

    const initialized = db.prepare("SELECT value FROM app_meta WHERE key = 'initialized'").get();
    if (!initialized) seedDatabase(db, realNow);
    return db;
  } catch (error) {
    try {
      db?.close();
    } catch {
      // ignore close failure while surfacing the startup error
    }
    throw error;
  }
}

function seedDatabase(db, realNow) {
  const t0 = toIso(SCENARIO_START_MS);
  db.exec('BEGIN IMMEDIATE');
  try {
    // ---- Users (the four sample PINs) -------------------------------------
    const insertUser = db.prepare('INSERT INTO users (id, name, role, salt, pin_hash) VALUES (?, ?, ?, ?, ?)');
    const users = [
      ['u_arun', 'Arun', 'technician', '1111'],
      ['u_priya', 'Priya', 'reliability_eng', '2222'],
      ['u_mohan', 'Mohan', 'storekeeper', '3333'],
      ['u_manager', 'Plant Manager', 'approver', '4444'],
    ];
    for (const [id, name, role, pin] of users) {
      const record = makePinRecord(pin);
      insertUser.run(id, name, role, record.salt, record.pin_hash);
    }

    // ---- Assets -----------------------------------------------------------
    const insertAsset = db.prepare(
      'INSERT INTO assets (id, name, cell, criticality, criticality_rank, description) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const assets = [
      ['M01', 'VMC-850', 'Cell 1', 'Tier-1', 1, 'Vertical machining centre — spindle line'],
      ['M05', '5-Axis Mill', 'Cell 2', 'Tier-1', 1, '5-axis milling centre — plant bottleneck'],
      ['M07', 'Surface Grinder', 'Cell 2', 'Tier-2', 2, 'Surface grinder'],
      ['M09', 'Boring Mill', 'Cell 3', 'Tier-1', 1, 'Boring mill — plant bottleneck'],
    ];
    for (const asset of assets) insertAsset.run(...asset);

    // ---- Spares -----------------------------------------------------------
    const insertSpare = db.prepare(
      `INSERT INTO spares (id, description, on_hand, reserved, reorder_point, unit_cost, low_stock_alerted)
       VALUES (?, ?, ?, ?, ?, ?, 0)`
    );
    const spares = [
      ['SP-BRG-6205', 'Spindle Angular Bearing', 3, 3, 4, 8500],
      ['SP-BELT-HTD', 'Timing Drive Belt', 2, 1, 2, 3200],
      ['SP-FILT-10U', 'Hydraulic Filter 10-Micron', 6, 1, 3, 1450],
      ['SP-COOL-20L', 'Synthetic Coolant Drum', 1, 0, 3, 4800],
    ];
    for (const spare of spares) insertSpare.run(...spare);

    // ---- PM schedules and their reservations ------------------------------
    const insertPm = db.prepare(
      `INSERT INTO pm_schedules (id, asset_id, due_at, spare_id, qty_required, status, risk_reason, created_at)
       VALUES (?, ?, ?, ?, ?, 'SCHEDULED', NULL, ?)`
    );
    const insertReservation = db.prepare(
      `INSERT INTO reservations
         (id, pm_id, spare_id, qty, original_qty, qty_preempted, qty_consumed, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, 'ACTIVE', ?, ?)`
    );
    const pms = [
      ['PM-M01', 'M01', '2026-11-11T08:00:00+05:30', 'SP-BRG-6205', 2],
      ['PM-M05', 'M05', '2026-11-15T08:00:00+05:30', 'SP-BELT-HTD', 1],
      ['PM-M07', 'M07', '2026-11-09T08:00:00+05:30', 'SP-FILT-10U', 1],
      ['PM-M09', 'M09', '2026-11-12T06:00:00+05:30', 'SP-BRG-6205', 1],
    ];
    for (const [id, assetId, dueAt, spareId, qty] of pms) {
      insertPm.run(id, assetId, toIso(dueAt), spareId, qty, t0);
      insertReservation.run(`RES-${id}`, id, spareId, qty, qty, t0, t0);
    }

    // ---- Historical and open work orders ----------------------------------
    const insertWo = db.prepare(
      `INSERT INTO work_orders
         (id, asset_id, type, status, description, reported_at, first_started_at, resolved_at, closed_at,
          needed_spare_id, needed_qty, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertEvent = db.prepare(
      `INSERT INTO work_order_events (wo_id, from_status, to_status, at, actor_id, note)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const seedWorkOrder = ({ id, asset, type, status, description, reported, started = null, waiting = null, resolved = null, closed = null, neededSpare = null, neededQty = null, actor = 'u_arun' }) => {
      insertWo.run(
        id, asset, type, status, description, toIso(reported), started ? toIso(started) : null,
        resolved ? toIso(resolved) : null, closed ? toIso(closed) : null,
        neededSpare, neededQty, actor
      );
      insertEvent.run(id, null, 'OPEN', toIso(reported), actor, type === 'PM' ? 'Preventive maintenance scheduled' : 'Breakdown reported');
      if (started) insertEvent.run(id, 'OPEN', 'IN_PROGRESS', toIso(started), actor, 'Work started');
      if (waiting) insertEvent.run(id, 'IN_PROGRESS', 'WAITING_FOR_PARTS', toIso(waiting), actor, 'Waiting for spare part — no free stock');
      if (resolved) insertEvent.run(id, 'WAITING_FOR_PARTS' === status ? 'WAITING_FOR_PARTS' : 'IN_PROGRESS', 'RESOLVED', toIso(resolved), actor, 'Work completed');
      if (closed) insertEvent.run(id, 'RESOLVED', 'CLOSED', toIso(closed), actor, 'Closed after verification');
    };

    seedWorkOrder({
      id: 'WO-398', asset: 'M01', type: 'BREAKDOWN', status: 'CLOSED',
      description: 'Spindle drive fault — machine tripped on start',
      reported: '2026-11-02T03:10:00+05:30', started: '2026-11-02T03:40:00+05:30',
      resolved: '2026-11-02T06:10:00+05:30', closed: '2026-11-02T06:10:00+05:30',
    });
    seedWorkOrder({
      id: 'WO-399', asset: 'M01', type: 'PM', status: 'CLOSED',
      description: 'Scheduled PM — spindle inspection and lubrication',
      reported: '2026-11-05T08:00:00+05:30', started: '2026-11-05T08:15:00+05:30',
      resolved: '2026-11-05T09:45:00+05:30', closed: '2026-11-05T09:45:00+05:30',
    });
    seedWorkOrder({
      id: 'WO-400', asset: 'M05', type: 'BREAKDOWN', status: 'CLOSED',
      description: 'Hydraulic pressure loss on A-axis clamp',
      reported: '2026-11-06T11:00:00+05:30', started: '2026-11-06T11:15:00+05:30',
      resolved: '2026-11-06T14:15:00+05:30', closed: '2026-11-06T14:15:00+05:30',
    });
    seedWorkOrder({
      id: 'WO-401', asset: 'M05', type: 'BREAKDOWN', status: 'WAITING_FOR_PARTS',
      description: 'Spindle seized — bearing replacement required',
      reported: '2026-11-10T02:15:00+05:30', started: '2026-11-10T02:30:00+05:30',
      waiting: '2026-11-10T02:30:00+05:30',
      neededSpare: 'SP-BRG-6205', neededQty: 1,
    });

    // ---- Sequences --------------------------------------------------------
    db.prepare("INSERT INTO sequences (name, value) VALUES ('work_order', 401), ('pr', 1000)").run();

    // ---- Clock + initialisation markers ------------------------------------
    const setMeta = db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)');
    setMeta.run('clock_anchor_real', String(realNow()));
    setMeta.run('clock_anchor_scenario', String(SCENARIO_START_MS));

    // ---- Initial low-stock reconciliation ---------------------------------
    // One PR for each item already at/below its reorder point at first boot.
    // Later decreases are handled inside issueSpare's transaction.
    const lowRecipients = db
      .prepare("SELECT id FROM users WHERE role IN ('storekeeper','approver') ORDER BY id")
      .all();
    for (const spareId of ['SP-BRG-6205', 'SP-BELT-HTD', 'SP-COOL-20L']) {
      const spare = db.prepare('SELECT * FROM spares WHERE id = ?').get(spareId);
      if (!spare || spare.available > spare.reorder_point) continue;

      const prId = `PR-${nextSeq(db, 'pr')}`;
      const qty = Math.max(spare.reorder_point - spare.available, 1);
      db.prepare(
        `INSERT INTO purchase_requisitions
           (id, spare_id, qty_requested, qty_received, unit_cost, status, trigger_available, note, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, 'OPEN', ?, ?, ?, ?)`
      ).run(
        prId, spareId, qty, spare.unit_cost, spare.available,
        `Auto-raised at first boot: free stock ${spare.available} <= reorder point ${spare.reorder_point}`,
        t0, t0
      );
      db.prepare('UPDATE spares SET low_stock_alerted = 1 WHERE id = ?').run(spareId);

      insertActivity(db, {
        at: t0, actorLabel: 'System', type: 'PR_CREATED',
        message: `${prId} auto-raised for ${qty} × ${spareId} (free stock ${spare.available} <= reorder point ${spare.reorder_point}).`,
        entityType: 'purchase_requisition', entityId: prId,
      });

      for (const recipient of lowRecipients) {
        insertNotification(db, {
          userId: recipient.id,
          type: 'LOW_STOCK_PR',
          title: `Low-stock PR ${prId} — ${spareId}`,
          body: `${spare.description}: free stock ${spare.available} is at/below reorder point ${spare.reorder_point}. Requested ${qty} × ${spareId} at Rs ${spare.unit_cost.toLocaleString('en-IN')} each.`,
          entityType: 'purchase_requisition',
          entityId: prId,
          createdAt: t0,
          dedupeKey: `pr:${prId}:created:${recipient.id}`,
        });
      }
    }

    setMeta.run('initialized', '1');
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure and rethrow seed error
    }
    throw error;
  }
}
