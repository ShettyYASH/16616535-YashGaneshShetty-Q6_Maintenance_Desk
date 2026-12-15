# DESIGN — Unit-2 Maintenance Work-Order & Critical Spares Desk

**Status:** scope approved (Prompts 003/004); implemented and verified in the
90-minute slice. Detailed requirement/assumption IDs live in
`REQUIREMENTS_CHECKLIST.md`; decisions and their history live in `DECISIONS.md`.

## 1. Problem and scope

Unit-2 must reconcile three conflicts without breaking stock truth:

1. **Emergency vs. PM reservations** — Arun needs a bearing at 2 AM for M05 when
   free stock is 0 because all 3 bearings are reserved for routine PMs.
2. **Reliability truth** — Priya needs MTTR/MTBF from unplanned breakdowns only,
   with wrench time separated from waiting-for-parts time and immediate `AT_RISK`
   flags when a PM loses its reserved part.
3. **Inventory truth** — Mohan needs non-negative stock, no bearing claimed by
   two work orders, and one PR alert per low-stock episode.

**Delivered vertical slice:** PIN login with four roles; persistent assets, PM
schedules/reservations and spares; work-order lifecycle and timing; atomic
emergency issue with PM preemption and in-app notifications; PR generation,
approval, rejection and receipt; per-asset/plant reliability metrics; a
dependency-free browser SPA. No Docker/Compose (optional in the brief). Out of
scope: PM execution against schedules, hard BOM gates, email/SMS, partial PR
receipts, re-reservation of `AT_RISK` PMs (Option A, approved), pagination,
multi-plant tenancy and TLS.

## 2. Architecture

```
Browser SPA (public/index.html + styles.css + app.js)
       │ HTTP JSON + HttpOnly session cookie on LAN :8080
       ▼
Node 24 HTTP server (src/http.js) — static files, /api/*, sessions, RBAC
       ▼
MaintenanceService (src/domain.js) — rules + transactions
       ▼
SQLite via node:sqlite (src/db.js → data/maintenance.db)
```

- **Runtime:** Node 24 built-ins only (`node:http`, `node:sqlite`, `node:crypto`,
  `node:test`); zero npm dependencies, no native build.
- **Persistence:** SQLite file with WAL, foreign keys, `busy_timeout` and
  `BEGIN IMMEDIATE` write transactions; survives restarts. Tests use in-memory
  DBs with an injected clock.
- **Frontend:** vanilla HTML/CSS/ES module; no CDN or external assets; server
  JSON is the single source of truth. Polls notifications every 4 s; a new alert
  triggers a data refresh. Manual refresh and a 15 s idle refresh keep durations
  current.
- **Clock:** persisted scenario anchor starting 2026-11-10 02:45 IST (so WO-401
  has 15 min live wait and M07 is overdue) advancing with real time;
  `CLOCK_MODE=system` uses host time. Timestamps stored UTC ISO, displayed IST.
- **Seed assumptions:** WO-401 needs 1 × `SP-BRG-6205`; M07 PM due 08:00 IST;
  historical closed WOs have `closed_at = resolved_at`; initial PRs at first boot
  for items already at/below reorder (`PR-1001` BRG ×4, `PR-1002` BELT ×1,
  `PR-1003` COOL ×2). All inferred values are listed in `ASSUMPTIONS.md`.

## 3. Data model and stock invariant

Tables: `users`, `sessions`, `assets`, `spares`, `pm_schedules`, `reservations`,
`work_orders`, `work_order_events`, `spare_consumptions`, `preemptions`,
`purchase_requisitions`, `notifications`, `activity_log`, `app_meta`, `sequences`.

**Invariant:** at every committed state and for every spare,
`on_hand >= 0`, `reserved >= 0`, `available = on_hand - reserved >= 0`.
`available` is a generated stored column; table `CHECK` constraints enforce
`reserved <= on_hand`. `spares.reserved` always equals active PM reservation qty.
Only PM schedules hold reservations; WOs claim stock at issue time. A partial
unique index allows one active reservation per PM+spare, one active PR per spare,
and one active breakdown per asset. `low_stock_alerted` latches the PR episode.
All mutations touch related rows in one transaction; database constraints reject
negative or over-claimed stock regardless of application bugs.

## 4. Critical flows

### 4.1 Emergency issue and preemption (approved)
`POST /api/work-orders/:id/issue-spare {spare_id, qty, allow_preempt?}` (preview
via read-only `GET /api/issue-preview`). In one transaction:

1. Validate WO (not resolved/closed), spare, integer qty 1..10000.
2. Use free stock first (`free = min(qty, available)`); `shortfall = qty - free`.
3. Shortfall requires a `BREAKDOWN` WO and explicit `allow_preempt: true`;
   otherwise 409 and rollback.
4. Order eligible PM reservations by **latest `pm.due_at` first**, then
   less-critical asset (`criticality_rank` descending), then asset ID. Partial
   takes are allowed. Sample: PM-M09 (due 12 Nov) before PM-M01 (due 11 Nov).
5. If free + all eligible reservations cannot cover the request, rollback with
   409 — all-or-nothing, no partial preemption.
6. Apply: consumption row; decrement reservation qty, increase `qty_preempted`,
   mark `PREEMPTED` at zero; PM → `AT_RISK` with reason; preemption rows; update
   `on_hand -= qty` and `reserved -= preempted`. `CHECK`s validate atomically.
7. Insert one summary notification per issue for Priya (`reliability_eng`) and
   Mohan (`storekeeper`) with dedupe keys, plus an activity row.
8. If WO was `WAITING_FOR_PARTS`, append `WAITING_FOR_PARTS → IN_PROGRESS` at the
   same timestamp (resumes wrench time). An `OPEN` WO stays `OPEN`.
9. Run the low-stock PR check in the same transaction (§4.2).

**Option A (approved):** receiving a PR does NOT re-reserve an `AT_RISK` PM and
no re-reservation action exists; PMs stay flagged until manually planned outside
the slice. Notification and UI copy say this explicitly.

### 4.2 Purchase requisitions (approved)
After any stock decrease: if `available <= reorder_point` and
`low_stock_alerted = 0`, create one PR for `max(reorder_point - available, 1)`,
snapshot unit cost, set latch to 1, notify storekeeper + approver, log activity.
If latch is already 1, do nothing. A partial unique index on active PRs is a
second guard. First boot reconciles initial low items once. Latch clears when a
receipt leaves `available >= reorder_point`, or on rejection (no immediate auto
replacement; next stock decrease may start a new episode). Approval/rejection
never changes stock; only full-quantity receipt by storekeeper adds `on_hand`.

### 4.3 Work-order lifecycle (approved)
Only `OPEN → IN_PROGRESS`, `IN_PROGRESS ↔ WAITING_FOR_PARTS`,
`IN_PROGRESS → RESOLVED`, `RESOLVED → CLOSED` (everything else 409). Every
transition appends a timestamped `work_order_events` row; `first_started_at`,
`resolved_at`, `closed_at` are stored on the WO. Only technicians transition.

For each WO as of `now`: **wrench time** = sum of `IN_PROGRESS` intervals;
**wait for parts** = sum of `WAITING_FOR_PARTS` intervals; **total repair
elapsed** = `resolved_at - reported_at` (or `now - reported_at` while active);
**other/triage** = total − wrench − wait.

### 4.4 MTTR and MTBF (approved formulas)
Only `type = 'BREAKDOWN'` work orders count; PM work orders are excluded from both.

- **MTTR (per asset and pooled plant):** mean `resolved_at - reported_at` over
  `RESOLVED`/`CLOSED` breakdowns. Open WO-401 is excluded until resolved. Mean
  wrench, wait and other components are returned alongside. Seed: M01 `3h` from
  WO-398 (WO-399 PM ignored); M05 `3h 15m` from WO-400; plant `3h 07m 30s` over
  WO-398 and WO-400.
- **MTBF (per asset only):** mean gap between consecutive `reported_at` of that
  asset's breakdowns. An open breakdown is a known failure event, so M05 =
  WO-400 (06 Nov 11:00) → WO-401 (10 Nov 02:15) = **87h 15m**. M01 has one
  breakdown → `null` ("needs at least 2"), never zero. Plant MTBF is not averaged
  across dissimilar assets. API returns included/excluded WOs and intervals.

### 4.5 Auth and RBAC (approved matrix)
PIN-only login (salted scrypt hashes, 12 h HttpOnly SameSite=Lax session cookie,
hashed token in SQLite; demo shortcuts for assessment). All roles read plant data;
technician + reliability_eng create WOs; technician transitions; technician +
storekeeper issue spares; approver decides PRs; storekeeper receives; users read
only their own notifications. Server enforces every gate (403); UI hides
unavailable actions. No CSRF tokens/rate limiting/TLS (trusted-LAN demo).

## 5. API and UI summary

- Auth: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- Reads: `/api/assets`, `/api/pm-schedules`, `/api/work-orders`,
  `/api/work-orders/:id`, `/api/spares`, `/api/purchase-requisitions`,
  `/api/metrics`, `/api/notifications`, `/api/activity`, `/api/issue-preview`,
  `/api/health`.
- Writes: `POST /api/work-orders`, `/transition`, `/issue-spare`;
  PR `/approve|/reject|/receive`; notification `/read`, `/read-all`.
- Errors: `{error:{code,message,details?}}` with 400/401/403/404/409/413/415/500.
- SPA views: **Overview** (banners, KPIs, assets, inventory, reliability
  snapshot, active WOs, activity), **Work Orders** (master–detail, time bar,
  needed spare, actions, preemption preview modal, consumption evidence,
  timeline), **PM Schedule** (coverage, overdue, AT_RISK, preemption trail),
  **Spares & PRs** (stock cards, reservations, PR role actions), **Reliability**
  (plant hero, per-asset evidence and formulas). Bell panel handles notifications.

## 6. Trade-offs and verification

- SQLite single-process + `BEGIN IMMEDIATE` gives strong local invariants with
  zero operational dependencies for one LAN server; in-app DB notifications are
  atomic and restart-safe but deliver at polling latency (≤4 s).
- Latest-due preemption protects M01's nearer PM; PM-M09 remains `AT_RISK` after
  replenishment (accepted Option A, no re-reservation).
- **Verified:** `node --test` → 21 passed / 0 failed (13 domain, 6 API, helper).
  In-app Chromium checks at `http://localhost:8080` covered all four role logins:
  Arun's preemption preview + issue/resume, Priya's alert + reliability view,
  Manager approving PR-1001, Mohan receiving it with PM-M09 still `AT_RISK`.
  **Not claimed:** exhaustive mobile/cross-browser testing, other modal flows, or
  timing the 30-second logging goal.
