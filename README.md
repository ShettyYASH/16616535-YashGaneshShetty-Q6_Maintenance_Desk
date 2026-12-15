# 16616535-YashGaneshShetty-Q6_Maintenance_Desk

# Unit-2 Maintenance Work-Order & Critical Spares Desk

LAN-only maintenance desk for Unit-2: report breakdowns, issue critical spares
without breaking stock invariants, protect PM reservations transparently, raise
duplicate-safe purchase requisitions, and compute MTTR/MTBF from unplanned
breakdowns only.

Built from scratch for the Q6 candidate brief. **Zero npm dependencies, no Docker,
no build step.**

---

## 1. Requirements

- **Node.js 24 or newer** (uses the built-in `node:sqlite` module). Verified on
  Node `v24.18.0` on Windows.
- A modern browser (shop-floor LAN browser, desktop or mobile width).
- Port `8080` available on the machine (or set `PORT`).
- No `npm install` is needed. No internet access is required at runtime (no CDN
  or external assets).

## 2. Run the application

Open a terminal in the project root and run:

```powershell
node --version    # must be v24.x or newer
node server.js
```

Expected startup output:

```text
Unit-2 Maintenance Desk
  URL        http://localhost:8080
  LAN bind   0.0.0.0:8080
  Database   <project>\data\maintenance.db
  Clock      scenario (2026-11-09T21:15:00.000Z)
  Demo PINs  Arun 1111 | Priya 2222 | Mohan 3333 | Plant Manager 4444
```

Open **http://localhost:8080** in a browser. Other machines on the same LAN can
use `http://<server-lan-ip>:8080`.

Stop the server with `Ctrl+C` (it closes the HTTP server and SQLite cleanly).

### Environment variables (optional)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address (LAN reachable) |
| `DB_PATH` | `<project>/data/maintenance.db` | SQLite database file; created on first run |
| `CLOCK_MODE` | `scenario` | `scenario` = plant clock anchored at 2026-11-10 02:45 IST and advancing with real time; `system` = host clock |

Example: `$env:PORT=8081; node server.js` (PowerShell).

### Persistence and resetting demo data

- State is persisted in `data/maintenance.db` (WAL mode) and survives restarts.
- First run seeds the sample plant data and three initial low-stock PRs at the
  scenario start. Restarts do **not** reseed.
- To reset to the original sample: stop the server, delete the `data` folder,
  then run `node server.js` again.

```powershell
# after stopping the server
Remove-Item -Recurse -Force .\data
node server.js
```

## 3. Demo accounts

| User | PIN | Role | Main things to try |
|---|---|---|---|
| Arun | `1111` | `technician` | Open WO-401, issue emergency bearing with preemption preview, resolve/close WOs, report breakdowns |
| Priya | `2222` | `reliability_eng` | Read MTTR/MTBF and wrench-vs-wait breakdown, see PM AT_RISK flags and notification |
| Mohan | `3333` | `storekeeper` | Inspect crib/reservations, receive approved PRs, issue spares |
| Plant Manager | `4444` | `approver` | Approve or reject purchase requisitions |

The login screen shows convenient demo account buttons (sample PINs from the
brief). Sessions use HttpOnly `SameSite=Lax` cookies for 12 hours, stored as
hashed tokens in SQLite.

## 4. Two-minute walkthrough

1. **Arun (1111)** → sign in → **Open WO-401** (M05 5-Axis Mill, waiting for parts,
   needs 1 × `SP-BRG-6205`, free stock 0, reserved 3).
2. Click **Issue emergency spare**. The modal previews:
   - free stock used first (0 here), shortfall 1;
   - preemption takes from **PM-M09** (latest due, 12 Nov 06:00) before PM-M01
     (due 11 Nov 08:00);
   - PM-M09 will be flagged `AT_RISK`; Priya and Mohan will be notified atomically.
   Confirm **Preempt & issue spare**. WO-401 resumes `IN_PROGRESS`; stock becomes
   `on_hand=2, reserved=2, available=0`; PM-M09 shows `AT_RISK`.
3. Switch to **Priya (2222)** in another tab/browser: the notification bell shows
   the `PM AT_RISK` alert (polled every 4 s) and the PM schedule and overview show
   PM-M09 at risk. Her **Reliability** view shows:
   - Plant MTTR `3h 07m 30s` from WO-398 and WO-400 only; WO-399 (planned PM) is
     excluded; open WO-401 is excluded from MTTR.
   - M05 MTBF `87h 15m` between WO-400 (06 Nov 11:00) and WO-401 (10 Nov 02:15).
   - M01 MTBF "needs at least 2 breakdowns" (not zero).
4. Switch to **Plant Manager (4444)** → **Spares & PRs** → approve e.g. `PR-1001`
   (SP-BRG-6205 × 4). Then **Mohan (3333)** → receive it. Stock rises and free
   stock reaches the reorder point, but **PM-M09 deliberately remains `AT_RISK`**
   (approved Option A: replenishment does not auto-re-reserve a PM; there is no
   re-reservation action in this slice).
5. Resolve WO-401 as Arun, then close it; refresh Priya's Reliability view to see
   WO-401 enter M05 MTTR with wrench time separated from waiting-for-parts time.
6. Low-stock demo: issue `SP-FILT-10U` against a breakdown/work order until free
   stock drops from 5 to ≤ 3. Exactly one PR is raised (quantity
   `max(reorder_point − available, 1)`), regardless of repeated or concurrent
   consumptions.

## 5. Implemented behaviour

### Stock invariants
- `on_hand >= 0`, `reserved >= 0`, `available = on_hand − reserved >= 0`.
- SQLite table `spares` has a generated stored column `available` and `CHECK`
  constraints. `spares.reserved` equals the sum of active PM reservation rows.
- All stock mutations run inside `BEGIN IMMEDIATE` transactions; parallel
  contention tests prove no last-unit double claim and no duplicate PR alert.

### Emergency preemption (approved policy)
- Free stock is always used first.
- A shortfall can preempt reserved PM stock only for a `BREAKDOWN` work order
  with explicit `allow_preempt: true` consent (UI checkbox checked by default
  with preview; API default is false).
- Ordering: latest PM `due_at` first → less-critical asset (`criticality_rank`
  descending) → asset ID. Partial takes are supported.
- All-or-nothing: if free + eligible reserved stock cannot cover the request, 409
  is returned and nothing changes.
- In the same transaction: consumption row, reservation decrement / `PREEMPTED`,
  PM `AT_RISK` + reason, preemption rows, stock update, notifications for Priya
  and Mohan, activity log, and resume of a `WAITING_FOR_PARTS` WO to `IN_PROGRESS`.
- **Approved limitation (Option A):** receiving a PR does not re-reserve an
  `AT_RISK` PM and no re-reservation endpoint/UI exists. PM-M09 stays `AT_RISK`
  after PR-1001 is received.

### Work-order lifecycle
`OPEN → IN_PROGRESS ↔ WAITING_FOR_PARTS → RESOLVED → CLOSED` (other transitions
return 409). Every transition writes a `work_order_events` row with timestamp,
actor and note. Issuing a spare to a `WAITING_FOR_PARTS` WO auto-resumes it;
issuing to an `OPEN` WO does not start it. Only technicians change status;
technicians and storekeepers issue spares. One active breakdown per asset.

Durations: wrench = sum of `IN_PROGRESS` intervals; wait = sum of
`WAITING_FOR_PARTS` intervals; total = `resolved_at − reported_at` (or now);
other = total − wrench − wait.

### MTTR / MTBF (approved formulas)
- Only `BREAKDOWN` WOs count. Planned PM WOs are excluded from both metrics.
- **MTTR** = mean `resolved_at − reported_at` over `RESOLVED`/`CLOSED`
  breakdowns. Open WO-401 is excluded until resolved; mean wrench, mean wait and
  mean other/triage are reported alongside.
- **MTBF** = mean gap between consecutive `reported_at` of breakdowns per asset;
  an open breakdown is a known failure event. Needs ≥ 2 breakdowns; otherwise
  null ("needs at least 2"), never fabricated as zero. Plant MTBF is not averaged
  across assets.
- Sample values: M01 MTTR `3h`, MTBF insufficient data; M05 MTTR `3h 15m` at seed,
  MTBF `87h 15m`; plant MTTR `3h 07m 30s` over WO-398 and WO-400.

### Purchase requisitions (approved workflow)
- Trigger: after a stock-decreasing issue (inside the same transaction),
  `available <= reorder_point` and `low_stock_alerted = 0`.
- `low_stock_alerted` latches one PR per low-stock episode; a partial unique index
  on active (`OPEN`/`APPROVED`) PRs per spare is a second guard. Concurrent
  consumptions serialize and cannot raise duplicates.
- Qty = `max(reorder_point − available, 1)`; unit cost snapshotted.
- First boot raises one PR for items already low: `PR-1001` BRG ×4, `PR-1002`
  BELT ×1, `PR-1003` COOL ×2. `SP-FILT-10U` starts healthy and demonstrates
  threshold crossing.
- Lifecycle: `OPEN → APPROVED → RECEIVED` (storekeeper adds stock) or
  `OPEN → REJECTED`. Approver decides; storekeeper receives; receipts are full
  quantity only. Latch clears on receipt when new available ≥ reorder point, or
  on rejection (without immediately raising another PR). Approval never changes
  stock.
- Notifications: creation → storekeeper + approver; approve/reject → storekeeper.

### Notifications & UI
- Persisted in-app notifications, polled every 4 s. A new notification shows a
  toast and triggers a data refresh. Read / mark-all-read via bell panel.
- Five-view vanilla SPA (no framework/CDN): Overview, Work Orders, PM Schedule,
  Spares & PRs, Reliability. Demo PIN buttons on login; role-aware action buttons;
  server-side RBAC independently enforced.

## 6. API summary

All `/api/*` routes except `POST /api/auth/login`, `POST /api/auth/logout` and
`GET /api/health` require a valid session cookie. Errors use
`{ "error": { "code", "message", "details"? } }`.

| Method & path | Role | Purpose |
|---|---|---|
| `GET /api/health` | public | Liveness + current plant time |
| `POST /api/auth/login` `{pin}` | public | Create 12h session cookie |
| `POST /api/auth/logout` | any | Delete session, clear cookie |
| `GET /api/auth/me` | any | Current user |
| `GET /api/assets`, `/api/pm-schedules`, `/api/work-orders`, `/api/work-orders/:id` | any | Plant reads |
| `POST /api/work-orders` `{asset_id, type?, description, needed_spare_id?, needed_qty?}` | technician, reliability_eng | Create work order (default type BREAKDOWN) |
| `POST /api/work-orders/:id/transition` `{to_status, note?}` | technician | Lifecycle transition |
| `GET /api/issue-preview?work_order_id=&spare_id=&qty=&allow_preempt=` | any | Read-only preemption preview |
| `POST /api/work-orders/:id/issue-spare` `{spare_id, qty, allow_preempt?}` | technician, storekeeper | Issue/preempt spare atomically |
| `GET /api/spares`, `/api/purchase-requisitions` | any | Stock + PR reads |
| `POST /api/purchase-requisitions/:id/approve` or `/reject` `{note?}` | approver | Decide OPEN PR |
| `POST /api/purchase-requisitions/:id/receive` | storekeeper | Receive APPROVED PR into stock |
| `GET /api/metrics` | any | MTTR/MTBF with included/excluded evidence |
| `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` | any | Own notifications only |
| `GET /api/activity?limit=25` | any | Recent audit feed |

## 7. Tests

```powershell
node --test
```

Last complete run: **21 passed, 0 failed** (13 domain tests + 6 API tests + test
helper file counted as one; ~4.6 s). No test framework or dependency is needed.

- `test/domain.test.js` — seed invariants, metrics exclusions/updates, preemption
  order/partial take/consent/rollback, lifecycle and durations, PR dedupe and
  episode latch, PR approve/receive/reject, approved Option A limitation.
- `test/api.test.js` — static assets, health/login/logout/me, RBAC gates, full
  preemption HTTP flow, parallel last-unit contention, parallel threshold-crossing
  PR creation, HTTP PR approve/receive.
- Tests use fresh in-memory SQLite databases and an injected clock.

## 8. Project structure

```text
server.js                  process entry point (LAN :8080)
src/db.js                  schema, CHECK constraints, seed data, transactions
src/domain.js              business rules, preemption, PR logic, metrics
src/http.js                HTTP router, static files, sessions, error mapping
src/auth.js                PIN hashing, session helpers
src/clock.js               persisted scenario clock / system clock
src/errors.js              AppError
public/index.html          login + app shell
public/styles.css          responsive industrial styling
public/app.js              browser SPA (rendering, modals, polling)
test/                      node:test suites + helpers
DESIGN.md, ASSUMPTIONS.md, DECISIONS.md, PROMPTS.md, REQUIREMENTS_CHECKLIST.md, AUDIT_REPORT.md
data/maintenance.db        created on first run (gitignored)
```

## 9. Scope and known limitations

- **Option A approved limitation:** `AT_RISK` PMs stay flagged after stock
  replenishment; there is no re-reservation workflow. The notification and UI
  wording say so explicitly.
- No PM execution/completion workflow against `pm_schedules`; PM schedules and
  reservations are monitored/protected only. New PM-type work orders may be
  created via the API but not from the UI.
- No hard BOM gate: resolving a WO is not blocked if a needed spare was not
  issued; needed spare/qty is guidance.
- No email/SMS/WebSocket delivery — in-app notifications polled every 4 s.
- Auth is a demo PIN-only single-server design: no CSRF tokens, rate limiting,
  account lockout, TLS, or multi-tenant support. Do not expose beyond a trusted LAN.
- Full PR receipt only; no partial receipts, price edits, supplier management, or
  purchase orders beyond PR receipt. No editing/deleting historical records, no
  pagination, single Node process with SQLite.
- Scenario clock: "Today" is 2026-11-10 IST; plant time starts at 02:45 IST and
  advances with real elapsed time from a persisted anchor. Use `CLOCK_MODE=system`
  to use the host clock instead.
- Docker is not used, so no Compose file is included.
- Browser verification was performed against the local server for all four demo
  roles and the main preemption/PR flows; it is not an exhaustive cross-browser
  or mobile-device test suite.

## 10. Requirements, design and decisions

- `DESIGN.md` — concise architecture, invariants, flows, metrics and trade-offs.
- `ASSUMPTIONS.md` — every inferred value/design decision, with approvals.
- `DECISIONS.md` — What works / What partly works / What I did not do, ADRs, and
  where the AI was wrong.
- `PROMPTS.md` — chronological raw prompt log (Prompt 001–004).
- `REQUIREMENTS_CHECKLIST.md` — ID-tagged requirement/assumption/question tracker.
- `AUDIT_REPORT.md` — pre-implementation audit findings and corrections.

The final typed reflection is intentionally not included here: it must be written
personally by the candidate in their own words.
