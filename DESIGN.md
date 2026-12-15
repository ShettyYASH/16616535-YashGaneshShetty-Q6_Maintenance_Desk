# DESIGN — The Maintenance Work-Order & Critical Spares Desk

> **STATUS: PLANNING GATE — awaiting user approval (Prompt 002). No application
> code will be added or changed until approval.** The repo already contains
> work from an earlier turn; see the top of `DECISIONS.md` for the honest state.
> This document is the **proposed** design. Items marked **(A-xx)** are
> assumptions not stated in the brief and require confirmation (see
> `REQUIREMENTS_CHECKLIST.md` §14–15 and `ASSUMPTIONS.md`).

## 1. Problem and scope

Unit-2 coordinates preventive maintenance (PM), unplanned breakdowns, and a small
spares crib. The three conflicts we must resolve are:

1. **Emergency vs. routine PM reservations.** Arun (technician) needs a bearing
   when free stock is zero, while bearings are reserved for future PMs.
2. **Reliability truth.** Priya (reliability engineer) needs MTTR/MTBF based only
   on unplanned breakdowns, split into wrench time vs. waiting-for-parts time.
3. **Inventory truth.** Mohan (storekeeper) needs non-negative stock, no
   double-claimed bearings, and exactly one purchase requisition (PR) per
   low-stock episode.

The deliverable is a LAN-only vertical slice on `:8080`: a persistent API, an
in-browser shop-floor UI, automated tests, and honest design/decision/prompt logs.
It is built from scratch; the brief is the only input.

### In scope for the 90-minute slice

- PIN login and four roles: `technician`, `reliability_eng`, `storekeeper`, `approver`.
  The action-by-action permission matrix is **proposed (A-01)** — the brief gives
  only the role names and PINs.
- Assets, PM schedules with reserved spares, and spares stock (explicit sample data).
- Work-order lifecycle: `OPEN -> IN_PROGRESS <-> WAITING_FOR_PARTS -> RESOLVED -> CLOSED`.
  The reading of the arrow after `WAITING_FOR_PARTS` is an **open question (Q-03)**.
- Atomic emergency spare issue with PM-reservation preemption and in-app notifications.
  The preemption ordering, consent step and notification channel are **proposed (A-03, A-04)**.
- Automatic PR generation. Approval/rejection and stock receipt are a **proposed
  extension (A-02)** — the brief explicitly requires only the automatic PR alert.
- Per-asset MTTR / MTBF with an auditable calculation breakdown. The exact formulas
  are **proposed (A-08)**; plant-level MTTR is an extra, not a brief requirement.
- A responsive, dependency-free single-page UI with five views. The brief requires
  only browser access on `:8080`; the view list and interaction design are **proposed (A-12)**.

The authoritative, ID-tagged list of every explicit requirement and every
assumption is in `REQUIREMENTS_CHECKLIST.md`.

### Deliberately out of scope

PM completion/execution against a schedule, BOM validation for every possible
spare, purchasing beyond PR receipt, email/SMS gateways, editing/deleting
historical records, pagination, multi-plant tenancy, TLS, and Docker.

## 2. Runtime and architecture

- **Runtime:** Node.js 24 (already installed), using only built-ins:
  `node:http`, `node:sqlite`, `node:crypto`, `node:test`. No `npm install` is
  required and there is no native build step.
- **Database:** SQLite via `DatabaseSync`, persisted at `data/maintenance.db`
  with WAL mode and foreign keys enabled. It survives restarts. An in-memory DB
  is used by tests.
- **Server:** one Node process serving JSON under `/api/*` and static files from
  `public/` on `0.0.0.0:8080` (LAN reachable). Bind address/port/db path are
  configurable through `PORT`, `HOST`, `DB_PATH`.
- **Frontend:** vanilla HTML/CSS/ES modules (`public/index.html`, `styles.css`,
  `app.js`). No CDN or build tooling, so it works offline on the shop floor.
  Server-rendered JSON is the single source of truth; the UI re-fetches after
  every mutation and polls notifications every few seconds.
- **Layers:**
  - `src/db.js` — schema, seed data, transaction helper.
  - `src/clock.js` — scenario/system clock.
  - `src/domain.js` — all business rules and invariant-preserving mutations.
  - `src/http.js` — routing, sessions/cookies, role gates, static files.
  - `server.js` — process entry point.
- **Why this stack:** zero install risk on the evaluator's machine, one process,
  easy persistence, and SQLite transactions/constraints are enough to make stock
  invariants strong rather than merely promised in code.

## 3. Data model and invariants

All timestamps are stored as canonical UTC ISO-8601 strings and displayed in IST
(`Asia/Kolkata`). All stock-changing work happens inside `BEGIN IMMEDIATE`
transactions; `busy_timeout` is set for safety.

| Table | Purpose / key columns |
|---|---|
| `users`, `sessions` | Users with role and salted PIN hash; hashed session tokens with expiry. |
| `assets` | Asset, cell, `criticality` (`Tier-1/2/3`) and `criticality_rank` (1 = most critical). |
| `spares` | `on_hand`, `reserved`, generated stored `available`, `reorder_point`, `unit_cost`, `low_stock_alerted`. |
| `pm_schedules` | Asset, `due_at`, required spare and qty, `status` (`SCHEDULED`/`AT_RISK`/`COMPLETED`), `risk_reason`. |
| `reservations` | A PM's claim on a spare: `qty`, `original_qty`, `qty_preempted`, `qty_consumed`, `status` (`ACTIVE`/`PREEMPTED`/...); partial unique index allows one `ACTIVE` reservation per PM + spare. |
| `work_orders` | Asset, `type` (`BREAKDOWN`/`PM`), `status`, description, `reported_at`, `first_started_at`, `resolved_at`, `closed_at`, optional needed spare + qty. Partial unique index: at most one active breakdown per asset. |
| `work_order_events` | Append-only status transitions with timestamp, actor, note — the source for wrench/wait durations. |
| `spare_consumptions` | Each issue: WO, spare, qty, free-qty-used, preempted qty, unit cost. |
| `preemptions` | Each reservation unit taken for an emergency WO: reservation, PM, spare, WO, consumption, qty. |
| `purchase_requisitions` | Spare, requested/received qty, status (`OPEN`/`APPROVED`/`REJECTED`/`RECEIVED`), trigger stock level, approvals/receipt. Partial unique index: at most one `OPEN`/`APPROVED` PR per spare. |
| `notifications` | Persisted in-app notification per recipient, with dedupe key and read timestamp. |
| `activity_log` | Recent human-readable audit feed. |
| `app_meta`, `sequences` | Clock anchors and readable IDs (`WO-402`, `PR-1003`, ...). |

### Stock invariant

At every committed state, for every spare:

```
on_hand >= 0, reserved >= 0, available = on_hand - reserved >= 0
```

`available` is a **generated stored column** (`on_hand - reserved`) and the
table has `CHECK (on_hand >= 0 AND reserved >= 0 AND reserved <= on_hand)`.
No code can write a contradictory `available`. In addition, `spares.reserved`
always equals the sum of `qty` over `ACTIVE` PM reservations; every function
that changes one changes the other in the same transaction, and tests assert
the equality.

Work orders do not hold soft reservations: they **claim physical units at issue
time** by atomically consuming free stock and/or preempted PM reservations. Two
WOs therefore cannot both claim the same bearing: the second transaction either
sees fewer free units (and fails or preempts a different PM reservation) or
sees zero and rolls back. `CHECK` constraints and synchronous serialized
`BEGIN IMMEDIATE` transactions are the backstop.

## 4. Critical flows

### 4.1 Emergency issue and PM preemption

Endpoint: `POST /api/work-orders/:id/issue-spare`
body `{ spare_id, qty, allow_preempt? }`. A read-only `GET /api/issue-preview`
runs the same planner so the UI can show consequences before confirming.
**The endpoint shape, consent flag and policy below are proposed (A-04, A-16);
the brief only asks us to decide and justify how the emergency case is handled.**

Inside one transaction:

1. Validate WO (active, not `RESOLVED`/`CLOSED`), spare, integer `qty > 0`.
2. `use_free = min(qty, available)`. Free stock is always used first.
3. `shortfall = qty - use_free`.
4. If `shortfall > 0`: only a `BREAKDOWN` WO with `allow_preempt: true` may
   continue. Otherwise the transaction rolls back with `409` and details.
5. Choose PM reservations for that spare, ordered by:
   **latest `pm.due_at` first**, then **less-critical asset first**
   (`criticality_rank DESC`), then `asset_id` for determinism. Rationale: protect
   the PM that is due soonest; a Tier-2 PM is a better donor than a Tier-1 PM if
   due dates tie. In the sample this picks **M09's PM (due 12 Nov)** before
   **M01's PM (due 11 Nov)**. Partial takes are allowed from a reservation;
   the PM is flagged if any of its required qty is now unreserved.
6. If free + all eligible reservations still cannot cover `qty`, roll back with
   `409` (all-or-nothing; no partial preemption is persisted).
7. Apply: insert `spare_consumptions`; decrement each chosen reservation's `qty`,
   increase `qty_preempted`, mark `PREEMPTED` when `qty` reaches 0; set the PM to
   `AT_RISK` with a fresh `risk_reason`; insert `preemptions`; decrement
   `spares.on_hand` by `qty` and `spares.reserved` by the preempted quantity.
   The `CHECK` constraints validate the result before commit.
8. **Atomic notification:** one summary notification (per affected PM/issue) is
   inserted for Priya (`reliability_eng`) and Mohan (`storekeeper`) in the same
   transaction. Each also gets an `activity_log` row. If the transaction fails,
   none of stock, reservations, PM status, notification, or WO state changes.
9. If the WO was `WAITING_FOR_PARTS`, append a `WAITING_FOR_PARTS -> IN_PROGRESS`
   event at the same timestamp, resuming wrench time. An `OPEN` WO stays `OPEN`
   until started. A `PREEMPTION` also feeds the low-stock PR check (section 4.2).

### 4.2 Purchase requisitions — once per low-stock episode

Rule: whenever `available <= reorder_point`, at most one PR is generated for
that low-stock episode. **The episode-latch mechanism, initial reconciliation at
first boot and approval/receipt lifecycle below are proposed (A-02, A-10); the
brief explicitly requires only an automatic, non-duplicated PR alert.**

- `spares.low_stock_alerted` is the episode latch. On every stock issue, after
  the stock update: if `available <= reorder_point` and the latch is 0, create
  one PR, set the latch to 1, notify every storekeeper and approver, and log
  activity. If the latch is already 1, do nothing even if 10 more issues occur.
- A partial unique index on `purchase_requisitions(spare_id) WHERE status IN
  ('OPEN','APPROVED')` is a second, database-level guard. The latch is checked
  and set inside the same `BEGIN IMMEDIATE` transaction as the consumption, so
  two concurrent requests serialize: the second sees the latch and cannot
  create a duplicate.
- Requested quantity = `max(reorder_point - available, 1)`, i.e. enough to bring
  free stock back to the reorder point. Unit cost is snapshotted on the PR.
- On the **first boot only**, initial stock at/below its reorder point is
  reconciled by raising one PR per such item (`SP-BRG-6205`, `SP-BELT-HTD`,
  `SP-COOL-20L`), so no low-stock item starts without an alert. `SP-FILT-10U`
  starts above its reorder point and is used to demonstrate threshold-crossing.
- PR lifecycle: `OPEN -> APPROVED -> RECEIVED` (stockkeeper receives and
  `on_hand` increases) or `OPEN -> REJECTED`. Receiving enough to make
  `available >= reorder_point`, or rejecting a PR, clears the latch without
  immediately generating another PR. The next stock decrease may start a new
  episode. Approval/rejection never changes stock; only receipt does.

### 4.3 Work-order lifecycle and durations

Allowed transitions only (everything else is `409`):
`OPEN -> IN_PROGRESS -> WAITING_FOR_PARTS -> IN_PROGRESS -> RESOLVED -> CLOSED`.
Forward timestamps are written on the first `IN_PROGRESS` (`first_started_at`),
`RESOLVED` (`resolved_at`), and `CLOSED` (`closed_at`). Every transition appends
a `work_order_events` row. Only a technician may transition (server-enforced).

From event history, for each WO as of `now`:

- **Wrench time** = sum of completed (and, if currently `IN_PROGRESS`, ongoing)
  `IN_PROGRESS` intervals.
- **Wait-for-parts time** = sum of `WAITING_FOR_PARTS` intervals.
- **Total repair elapsed** = `resolved_at - reported_at` for resolved/closed
  WOs, or `now - reported_at` for active WOs. **Other/triage** = total − wrench
  − wait (includes time before first start and admin time before resolution).

### 4.4 MTTR and MTBF (Priya's metrics)

Only `type = 'BREAKDOWN'` work orders are inputs. Planned PM work orders are
excluded from both metrics. **The report-to-restore MTTR window and including
open WO-401 as an MTBF failure event are proposed interpretations (A-08, Q-04),
to be confirmed before coding continues.**

**MTTR (per asset and plant):** mean of `resolved_at - reported_at` over
breakdowns with status `RESOLVED` or `CLOSED` (i.e. actual restore time is
known). Open breakdowns such as WO-401 are excluded from the MTTR denominator.
We also report the mean wrench and mean wait-for-parts components, plus mean
"other", so Priya can tell maintenance slowness from stores stockouts.

Sample at seed: M01 = 3h (WO-398; WO-399 PM excluded); M05 = 3h15m (WO-400;
WO-401 open and excluded); plant = mean(3h, 3h15m) = 3h07m30s. Wrench times:
M01 2h30m, M05 3h; wait = 0 in the closed sample history.

**MTBF (per asset):** sort all unplanned breakdowns by `reported_at` (the
failure event time) and take the mean of consecutive gaps. A currently open
breakdown is a failure that has already occurred, so it is the endpoint of an
interval even though it is excluded from MTTR. Sample: M05 = WO-400 reported
06 Nov 11:00 IST to WO-401 reported 10 Nov 02:15 IST = **87h15m**. M01 has only
one breakdown, so MTBF is reported as `null` / "needs at least 2 breakdowns"
rather than 0 or a fabricated number. WO-399 (PM) never enters the series.
A plant-level MTBF is not averaged across dissimilar assets; it is shown per
asset. The API returns included/excluded work orders and intervals so every
number is inspectable.

### 4.5 Proposed authentication and permissions (A-01, A-11)

> The brief provides four users with PINs and role names, but **does not specify
> a permission matrix, session mechanism or login UI**. Everything in this
> subsection is a proposal awaiting approval (Q-06, Q-11).

`POST /api/auth/login` accepts the 4-digit PIN only (the four sample PINs are
unique). The server finds the matching user by verifying a salted `scrypt`
hash, issues an HttpOnly `SameSite=Lax` session cookie valid for 12 hours, and
stores only the SHA-256 hash of the token. Logout deletes the session.

| Action | technician | reliability_eng | storekeeper | approver |
|---|---|---|---|---|
| View assets, PMs, WOs, stock, PRs, metrics | yes | yes | yes | yes |
| Create work order | yes | yes | no | no |
| Transition WO status | yes | no | no | no |
| Issue/preempt spare | yes | no | yes | no |
| Approve / reject PR | no | no | no | yes |
| Receive approved PR | no | no | yes | no |
| Read own notifications | yes | yes | yes | yes |

The UI hides unavailable actions and the server independently rejects them
(`403`). Demo account shortcuts on the login screen are an assessment
convenience documented in `ASSUMPTIONS.md`.

## 5. HTTP API summary

- Auth: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- Reads: `GET /api/assets`, `/api/pm-schedules`, `/api/work-orders`,
  `/api/work-orders/:id`, `/api/spares`, `/api/purchase-requisitions`,
  `/api/metrics`, `/api/notifications`, `/api/activity`,
  `/api/issue-preview?work_order_id=&spare_id=&qty=&allow_preempt=`
- Writes: `POST /api/work-orders`, `POST /api/work-orders/:id/transition`,
  `POST /api/work-orders/:id/issue-spare`,
  `POST /api/purchase-requisitions/:id/approve|reject|receive`,
  `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`
- `GET /api/health` (public liveness and current scenario time)

Errors use `{ "error": { "code", "message", "details"? } }` with 400/401/403/404/409.

## 6. UI and operating model

A single-page app with a login screen and five role-aware views:
**Overview** (alerts, KPIs, asset/inventory health, activity), **Work Orders**
(master–detail list with live wrench/wait breakdown, transition buttons, needed
spare, issue modal with server-computed preemption preview, timeline, and
consumption history), **PM Schedule** (coverage, overdue and `AT_RISK`
callouts), **Spares & PRs** (stock invariant view, active reservations, PR
actions), and **Reliability** (MTTR/MTBF formulas with included/excluded
evidence). A notification bell polls every few seconds for the logged-in user;
receiving a new notification triggers a data refresh so Priya/Mohan see an
`AT_RISK` PM or PR without manually reloading. The top bar shows the simulated
plant clock in IST.

## 7. Verification strategy

> The brief prescribes no test framework or coverage target. This is the proposed
> verification plan (`TEST-01`..`TEST-03` in `REQUIREMENTS_CHECKLIST.md`).

Planned automated `node --test` tests cover seed invariants, PIN auth/role gates,
lifecycle and duration math, MTTR/MTBF exclusions, latest-due-first preemption
and partial takes, rollback on insufficient stock, single-PR behavior across
the reorder threshold including parallel HTTP issues, PR approval/receipt
latching, and last-unit contention between two WOs. Every test runs against a
fresh in-memory database with an injected clock.

**Status of verification (do not overstate):**
- Prior turn, before this approval gate: 13 domain tests in `test/domain.test.js`
  were run and passed against the current backend core.
- `test/api.test.js` has not been executed; the HTML/CSS shell exists but
  `public/app.js` is missing, so the browser UI is not yet functional.
- No README exists yet. No end-to-end browser check has been done.

## 8. Planning gate, open questions and traceability

Before any new application code is written, the candidate must approve or amend
the items in `REQUIREMENTS_CHECKLIST.md` §14–15 (assumptions A-01..A-19 and
questions Q-01..Q-11) and `ASSUMPTIONS.md` "Unresolved questions requiring
approval". In particular:

- **Q-01:** whether to keep/audit, revise, or discard the existing frozen code.
- **Q-03:** whether `WAITING_FOR_PARTS` may go directly to `RESOLVED`.
- **Q-04:** the precise MTTR/MTBF formulas, especially open WO-401 in MTBF.
- **Q-05:** whether PR approval/receipt and first-boot PR reconciliation stay in scope.
- **Q-06:** the role permission matrix.

After approval, the build will proceed in small Git commits as listed in the
implementation roadmap delivered with this checklist.
