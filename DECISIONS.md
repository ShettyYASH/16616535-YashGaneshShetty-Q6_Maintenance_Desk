# DECISIONS — Honest Decision Log

> This file is updated as the build progresses. Status at design freeze
> (before application code): architecture and ADRs are decided; implementation
> and verification are pending. The final status is updated at the end.

## Top summary

### What works
- Pending implementation. Planned vertical slice: PIN auth + roles, persistent
  assets/PMs/spares, WO lifecycle, atomic emergency preemption with in-app
  notifications, PR generation + approval + receipt, MTTR/MTBF with evidence.

### What partly works
- Pending implementation.

### What I did not do
- Deliberately out of scope (see `DESIGN.md` §1): PM completion/execution,
  BOM enforcement, email/SMS, partial PR receipts, Docker, TLS, pagination.

---

## ADR-001 — Runtime and storage: Node 24 built-ins + SQLite

- **Decision:** Build on Node 24 with `node:http` and `node:sqlite`
  (`DatabaseSync`), no third-party dependencies, SQLite file in `data/`.
- **Alternatives:** Express + better-sqlite3 + React/Vite; Python/Flask + SQLite;
  Docker Compose with Postgres.
- **Why:** Zero install/build risk on the evaluator machine; SQLite transactions
  and CHECK constraints express the stock invariants strongly; one process is
  enough for a LAN desk; fastest path to a complete vertical slice inside 90
  minutes.
- **Revisit if:** the app needs multiple concurrent server processes, richer
  query/reporting needs, or the deployment host cannot provide Node 24.

## ADR-002 — Persistent DB with a seeded scenario clock

- **Decision:** Default to a persisted scenario clock anchored at
  `2026-11-10T02:45:00+05:30` plus real elapsed time; offer `CLOCK_MODE=system`.
- **Alternatives:** Use the host clock always; freeze time at 02:45 forever;
  ignore timestamps in seed data.
- **Why:** The brief pins "Today = 2026-11-10 IST" and gives sample events at
  02:15/02:30. Host time makes every PM look overdue and breaks the story;
  frozen time produces zero-duration actions. A persisted anchor keeps M07
  overdue, M01 "tomorrow", and lets newly performed actions produce meaningful
  wrench/wait intervals across restarts.
- **Revisit if:** this is connected to real plant data, where the host clock or
  a plant time source should be authoritative.

## ADR-003 — Emergency preemption policy: latest-due PM first, reservation transfer

- **Decision:** Consume free stock first; for a shortfall on a `BREAKDOWN` WO,
  take reserved units from the PM with the **latest due date first** (less
  critical asset breaks ties). Transfer the claim atomically: reduce the PM
  reservation, flag that PM `AT_RISK`, consume the physical unit for the WO, and
  notify Priya and Mohan in one transaction.
- **Alternatives:** (a) Refuse until stock arrives (fails M05's Rs 40,000/hour
  loss); (b) allow negative/over-reserved stock (violates the invariant and
  double-claims bearings); (c) preempt earliest-due PM first; (d) manual
  storekeeper override.
- **Why:** The invariant must hold, and the tiers are both Tier-1, so due date is
  the cleanest proxy for harm: taking M09's bearing (due in 2 days) leaves M01's
  PM (due tomorrow) fully protected. Flagging `AT_RISK` immediately and
  persisting notifications prevents the "silent PM failure" Priya warned about.
- **Revisit if:** PMs have unequal cost of delay by tier, if overdue PMs must
  never be preempted, or if a storekeeper should approve each preemption.

## ADR-004 — Stock invariants enforced by the database, not only by code

- **Decision:** Make `available` a generated stored column (`on_hand - reserved`),
  add CHECK constraints (`on_hand >= 0`, `reserved >= 0`, `reserved <= on_hand`),
  serialize all mutations in `BEGIN IMMEDIATE`, and keep one active reservation
  per PM/spare through a partial unique index.
- **Alternatives:** Compute available only in queries and trust service code;
  keep reservations only as numbers on the PM; use optimistic locking in app code.
- **Why:** Stakeholder conflicts are exactly where code paths get bypassed.
  Database constraints make negative or over-claimed stock unrepresentable;
  `available` can never disagree with its inputs. Tests also assert
  `reserved == SUM(active reservation qty)`.
- **Revisit if:** additional stock buckets (quarantine, in-transit) are added;
  then the generated column formula must be extended deliberately.

## ADR-005 — Work orders claim stock at issue, not via soft reservations

- **Decision:** Only PM schedules hold reservations. Work orders consume free
  stock and/or preempt/resolve PM reservations atomically at issue time.
- **Alternatives:** Let every WO reserve stock while waiting for parts.
- **Why:** The only evidenced reservation bucket is "Reserved (for PM)". Adding
  WO reservations would complicate the meaning of `reserved` and the sample's
  arithmetic (3 on hand = 2 M01 + 1 M09). Atomic issue still guarantees two WOs
  cannot both claim the same physical unit.
- **Revisit if:** a storekeeper needs to stage parts for a waiting WO before the
  technician collects them, or deliveries with lead times are reserved per WO.

## ADR-006 — PR dedupe: episode latch + active-PR unique index

- **Decision:** Trigger on `available <= reorder_point` during stock-decreasing
  issue transactions. `spares.low_stock_alerted` ensures at most one PR per
  low-stock episode; a partial unique index on active PRs is a second guard.
  On first boot, reconcile initial low-stock items with one PR each.
- **Alternatives:** Check only "is there an open PR?" (race-prone if done
  outside a transaction, and allows repeated PRs after rejection); check only in
  a background job (not immediate); check `on_hand` (ignores stock already
  promised to PMs).
- **Why:** Checking inside the same serialized transaction as the stock decrement
  means concurrent consumers cannot both create a PR. Reconciling at boot avoids
  silently ignoring the sample's already-low free stock. Ordering enough to
  return free stock to the reorder point gives a simple, explainable quantity.
- **Revisit if:** rejected PRs should re-alert automatically, or the plant wants
  economic order quantities / supplier lead times.

## ADR-007 — MTTR = report-to-restore; MTBF includes open failure events

- **Decision:** MTTR averages `resolved_at - reported_at` of resolved/closed
  `BREAKDOWN` WOs and separately reports mean wrench and wait times. MTBF
  averages consecutive gaps between `reported_at` timestamps of all `BREAKDOWN`
  WOs, including a currently open breakdown as an event endpoint. PM WOs are
  excluded everywhere. Missing data is `null`, never zero.
- **Alternatives:** MTTR from first start to resolve (hides triage delay);
  clock-stop MTTR excluding waiting (hides stockout impact); exclude open WOs
  from MTBF (loses a known failure event and makes M05's history look like only
  one failure); include PMs (explicitly forbidden by Priya).
- **Why:** This gives Priya one number for restoration delay plus a clean
  decomposition into maintenance slowness vs. stores stockout, and derives MTBF
  from failure occurrence times which are known even while the repair is open.
- **Revisit if:** the plant defines MTTR as hands-on repair only, tracks
  operating hours rather than calendar time, or wants to censor ongoing outages.

## ADR-008 — In-app notifications in the same transaction

- **Decision:** Persist per-recipient notification rows and an activity feed row
  inside the preemption/PR transaction. UI polls every 4 seconds; a new
  notification triggers a data refresh.
- **Alternatives:** WebSockets/SSE push; external email/SMS; only showing a
  banner on refresh.
- **Why:** True atomicity with data is simpler with DB rows than with external
  side effects; polling is robust on a LAN and needs no extra dependencies. It
  also survives restarts, unlike fire-and-forget push events.
- **Revisit if:** real-time sub-second delivery or out-of-band paging is needed;
  then an outbox relay with at-least-once delivery would replace polling.

## ADR-009 — Vanilla single-page frontend served by the API process

- **Decision:** Hand-written HTML/CSS/JS SPA, no framework, no CDN, master–detail
  work-order view, modal issue flow with server-computed preemption preview.
- **Alternatives:** React + Vite; server-side templates; TUI.
- **Why:** Shop-floor browsers need no build/server setup beyond one process;
  offline LAN works; the preview makes the consequential preemption decision
  visible before the user commits. A polished role-aware UI is achievable in
  the time box without tooling overhead.
- **Revisit if:** the UI grows many more views/interactions; then a typed
  component framework would reduce DOM bookkeeping risk.

## ADR-010 — PIN-only login with demo shortcuts, server-side RBAC

- **Decision:** Login with PIN alone; salted scrypt hashes; HttpOnly session
  cookie with hashed token; role checks enforced in domain methods and reflected
  in the UI; login page exposes demo account shortcuts for assessment.
- **Alternatives:** Username + password; JWT in localStorage; no auth / client
  only role switching.
- **Why:** Matches the brief's four PINs and shop-floor usability; avoids
  credentials in JS-readable storage; demo shortcuts make evaluator walkthroughs
  quick. PIN-only is acceptable only because this is a non-production LAN slice.
- **Revisit if:** deployed outside a demo; then add user identity + stronger
  credentials, rate limiting, CSRF tokens, and HTTPS.

---

## Where the AI was wrong and how I caught it

Status at design freeze: no application code has been generated yet, so this
section is intentionally pending. It will record concrete mistakes (or state
plainly that none were found) after implementation and test review.
