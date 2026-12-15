# ASSUMPTIONS

> **STATUS: PLANNING GATE — awaiting approval (Prompt 002).** No new application
> code will be written until the candidate approves the assumptions and answers
> the unresolved questions below. Every numbered item is a **proposal**, not a
> brief fact; the brief only states what is listed in
> `REQUIREMENTS_CHECKLIST.md` as explicit (E).

Every assumption below is deliberate. Where the brief was silent or ambiguous,
the chosen interpretation is stated so a reviewer can challenge it.

## Unresolved questions requiring approval (blocking)

These are the high-impact items to confirm before coding continues. Full context
is in `REQUIREMENTS_CHECKLIST.md` §15 (Q-01..Q-11).

1. **Existing work (Q-01).** Earlier turns already wrote backend code, tests and
   a partial frontend before this approval gate. Should that frozen work be kept
   and audited, revised, or discarded for a clean rebuild after approval?
2. **Preemption policy (Q-02; items 10–18 below).** Allow a BREAKDOWN WO to
   preempt reserved PM stock? Proposed: free stock first, latest-due PM first
   (M09 before M01), less-critical tie-break, partial takes allowed, all-or-nothing,
   explicit consent, only BREAKDOWN WOs. Is that the policy you want?
3. **Lifecycle reading (Q-03; item 16 below).** The brief writes
   `OPEN -> IN_PROGRESS <-> WAITING_FOR_PARTS -> RESOLVED -> CLOSED`. Can a
   waiting WO be resolved directly, or must it return to `IN_PROGRESS` first?
   Proposed: `WAITING_FOR_PARTS <-> IN_PROGRESS` only; issuing a spare to a
   waiting WO auto-resumes it to `IN_PROGRESS`.
4. **Metrics definitions (Q-04; items 26–32 below).** Confirm MTTR =
   `resolved_at - reported_at` over resolved/closed breakdowns only; wrench and
   wait shown separately; MTBF = gaps between `reported_at` of breakdowns
   **including open WO-401** (M05 = 87h15m); PM excluded; `null` if insufficient
   data; plant MTTR pooled; no plant MTBF.
5. **PR scope and initial state (Q-05; items 19–25 below).** The brief explicitly
   requires only the automatic, non-duplicated PR alert. Should we keep the
   added approve/reject + receive-into-stock workflow? Should items already at or
   below reorder at first boot (`SP-BRG-6205`, `SP-BELT-HTD`, `SP-COOL-20L`)
   get one initial PR each? What resets the dedupe latch (receipt at/above
   reorder, rejection)?
6. **Role permission matrix (Q-06; item 35 below).** The brief gives role names
   and PINs but no permissions. Confirm who can create WOs, change status, issue
   spares, approve/reject PRs, receive stock and view data.
7. **Seed interpretation and clock (Q-07; items 1–7 below).** Confirm WO-401
   needs 1 × `SP-BRG-6205`, M07 PM due 08:00 IST, historical closed WOs closed
   at `resolved_at`, and the scenario clock starting 2026-11-10 02:45 IST and
   advancing from a persisted anchor.
8. **Notification channel (Q-08; items 18, 24 below).** Proposed: persisted
   in-app notifications only, polled by the UI; preemption notifies Priya + Mohan
   in the same DB transaction; PR creation notifies storekeeper + approver. No
   email/SMS/push/WebSocket.
9. **PR workflow permissions (Q-09; item 25 below).** If the added workflow is
   kept: only `approver` approves/rejects, only `storekeeper` receives full
   quantity into stock, no partial receipts or price edits.
10. **Git identity and private remote (Q-10).** The local repo was initialised
    with placeholder identity `Candidate <candidate@example.local>` and has no
    remote. Confirm the commit identity and the private remote to push to once
    approved.
11. **README and final reflection (Q-11).** May `README.md` be created during
    the build phase (required root artifact)? Confirm the final typed reflection
    will be written by the candidate personally and not by the AI.

## Time and seed data

1. **Scenario clock by default.** "Today = 2026-11-10 IST" in the brief is
   treated as the plant's current day. On the first boot the scenario clock
   starts at `2026-11-10T02:45:00+05:30` and then advances with real elapsed
   time; its real-time anchor is persisted in `app_meta`, so restarts do not
   reset plant time. `CLOCK_MODE=system` switches to the host clock. All
   timestamps are stored in UTC ISO-8601 and rendered in IST. The 02:45 start
   was chosen so WO-401 (reported 02:15, started 02:30) has a visible 15-minute
   wait-for-parts interval at first load, and M07's PM due 2026-11-09 is overdue.
2. **WO-401 needs one `SP-BRG-6205`.** The sample table does not have a
   "required spare" column for work orders, but Arun's narrative (M05 spindle
   seized, bearing needed) and the open `WAITING_FOR_PARTS` WO-401 make this the
   only coherent reading. WO-401 is seeded as needing 1 × `SP-BRG-6205`,
   unresolved.
3. **WO-401's timestamps mean:** reported 02:15, first wrench start 02:30, and
   it moved to `WAITING_FOR_PARTS` at 02:30 (zero wrench time before waiting
   began). Its live wait time therefore grows from 02:30 until the bearing is
   issued, at which point it resumes `IN_PROGRESS`.
4. **M07 PM due time.** The brief says `2026-11-09 (OVERDUE)` without a time;
   we assume 08:00 IST, matching the other PM rows. Its spare is
   `SP-FILT-10U` qty 1.
5. **Closed sample work orders.** The sample history has `resolved` timestamps
   but no `closed` timestamp. For seeded historical WOs, `closed_at` is set
   equal to `resolved_at`, with a `RESOLVED -> CLOSED` event at the same
   instant. This adds no invented repair or wait duration.
6. **Seed WO-398..WO-401 actors/descriptions.** The brief gives IDs, assets,
   types, timestamps and statuses only. Short descriptions and using Arun as
   the actor for historical events are display-only filler and do not affect
   metrics or stock.
7. **New IDs** continue sequences: first user-created WO is `WO-402`; the
   three initial low-stock PRs are `PR-1001`..`PR-1003`, so the first
   auto-generated PR is `PR-1004` (tests read IDs from the API rather than
   hardcoding beyond the seeded ones).

## Spares, reservations and preemption

8. **PM reservations exist only for scheduled PMs.** At seed, one `ACTIVE`
   reservation is created for each PM for its full required qty. Work orders do
   not hold reservations; they consume physical units at issue time. This keeps
   the meaning of `reserved` unambiguous (stock held for PM demand).
9. **`reserved` is the total of active PM reservations.** No other buckets exist
   (e.g. no quality hold or WO soft reservation). `spares.reserved` is kept
   equal to the sum of active reservation rows in every transaction.
10. **Free stock is used before any reserved stock.** A breakdown first consumes
    `available`; preemption is only considered for the shortfall.
11. **Preemption is all-or-nothing per issue request.** If free stock plus all
    eligible PM reservations cannot satisfy the full requested quantity, the
    request fails with `409` and no partial preemption, consumption or
    notification is committed.
12. **Preemption requires explicit consent on a breakdown.** The API accepts
    `allow_preempt: true`; without it a shortfall is rejected. Only WOs of type
    `BREAKDOWN` may preempt; `PM` WOs never can. The UI turns the checkbox on by
    default for breakdowns and shows a server-computed preview before the user
    confirms.
13. **Preemption order:** latest PM `due_at` first; for equal due dates, the
    less-critical asset first (`criticality_rank` higher number first, so
    Tier-2 before Tier-1); then lexical asset ID. This is deterministic and
    protects the nearest PM. The sample therefore preempts `PM-M09` (due 12 Nov
    06:00) before `PM-M01` (due 11 Nov 08:00).
14. **Overdue PMs remain preemptable.** Their late due date naturally puts them
    last in the ordering, but if they are the only reservation they can still be
    preempted and flagged `AT_RISK`. The brief does not make overdue PMs
    sacrosanct.
15. **Partial preemption is supported.** If a reservation has qty 2 and only 1
    is needed, 1 is preempted, the reservation stays `ACTIVE` with qty 1, and
    the PM is flagged `AT_RISK` because its coverage is below required.
16. **Issue auto-resumes only `WAITING_FOR_PARTS`.** Issuing a spare to a
    `WAITING_FOR_PARTS` WO moves it to `IN_PROGRESS` in the same transaction.
    Issuing to an `OPEN` WO does not start it; issuing to `IN_PROGRESS` leaves
    status unchanged. Issuing to `RESOLVED`/`CLOSED` is rejected.
17. **A needed spare is guidance, not a hard BOM gate.** Resolving a WO does not
    programmatically verify that every needed spare was consumed; the lifecycle
    and UI make the expected path obvious. Automatic consumption of a needed
    spare is also not done: the user explicitly issues the spare.
18. **"Notify Priya and Mohan atomically" means persisted in-app notifications.**
    Notification rows for both users (plus the preemption/PM/stock updates and
    activity entry) are committed in the same SQLite transaction. There is no
    email/SMS gateway. The UI delivers them by polling `/api/notifications`
    every 4 seconds; a new notification triggers a full data refresh on the
    recipient's screen. Existing notifications are not pushed over WebSockets.

## Purchase requisitions

19. **Reorder threshold uses free stock.** The trigger compares `available`
    (`on_hand - reserved`) with `reorder_point`, not `on_hand`. This matches
    Mohan's "whenever free stock drops at or below reorder_point".
20. **Initial low-stock reconciliation.** On first database creation, every
    spare already at/below its reorder point gets one PR: `SP-BRG-6205`
    (available 0, reorder 4, qty 4), `SP-BELT-HTD` (available 1, reorder 2,
    qty 1), and `SP-COOL-20L` (available 1, reorder 3, qty 2). `SP-FILT-10U`
    (available 5, reorder 3) starts healthy and is used to exercise
    threshold-crossing. Without this reconciliation, the sample would launch
    with critically low items and no PR alert.
21. **One PR per low-stock episode.** `spares.low_stock_alerted` latches the
    episode. A PR is generated only on a stock-decreasing issue when available
    <= reorder point and the latch is 0; the same transaction sets the latch
    and inserts the PR. A partial unique index on active (`OPEN`/`APPROVED`) PRs
    per spare provides a second guard. Repeated consumption while the latch is
    1 creates no new PR.
22. **PR quantity and price.** Requested qty = `max(reorder_point - available, 1)`
    at trigger time, enough to restore free stock to the reorder point. Unit
    cost is the spare's current cost at trigger time (no taxes, freight,
    discounts or supplier selection).
23. **Episode end.** Receiving a PR resets the latch only if the resulting
    available stock is >= reorder point; otherwise it stays latched. Rejecting a
    PR also clears the latch, but does not immediately create a replacement PR;
    a later stock decrease may start a new episode. Approval does not change
    stock or the latch. There is no "order" status between approval and receipt.
24. **PR recipients.** Creation notifies all users with role `storekeeper` and
    `approver`; approve/reject notifies storekeepers. All are in-app only.
25. **Only the storekeeper receives stock; only the approver approves/rejects.**
    Receipt is full-quantity only (`qty_received = qty_requested`); partial
    receipts and price edits are out of scope.

## Reliability metrics

26. **MTTR is report-to-restore "downtime" MTTR.** For each resolved/closed
    unplanned breakdown, repair elapsed = `resolved_at - reported_at`. This
    captures the full restoration delay after the failure was reported,
    including triage and waiting for parts. To answer "is maintenance slow or is
    stores out of stock?", mean wrench, mean wait-for-parts and mean other time
    are returned alongside and sum to MTTR.
27. **Unresolved breakdowns are excluded from MTTR.** WO-401 has no restore
    time, so including it would invent a duration. It appears in an
    `excluded_from_mttr` evidence list until it is resolved, after which it is
    included automatically.
28. **Open breakdowns are failure events for MTBF.** MTBF uses consecutive
    gaps between `reported_at` timestamps of all unplanned `BREAKDOWN` WOs of an
    asset, including a currently open breakdown because the failure occurrence
    time is known. For M05 at seed this is WO-400 (06 Nov 11:00 IST) to WO-401
    (10 Nov 02:15 IST) = 87h15m. This is reviewable in the API/UI.
29. **PM work orders never enter MTTR or MTBF.** WO-399 and any future `PM`-type
    WO are excluded regardless of status.
30. **Insufficient data is `null`, not zero.** MTBF needs at least two
    breakdowns; MTTR needs at least one resolved breakdown. API fields are
    `null` with a reason/status; the UI renders an explicit "not enough data"
    label.
31. **Plant MTTR pools resolved breakdowns across assets** (mean of all included
    WOs, not mean of asset averages). Plant MTBF is not reported because
    averaging MTBF across different machines is not physically meaningful;
    MTBF is per asset.
32. **No failure-cause censoring or operating-hours normalization.** MTBF is
    calendar-time between reported failures; shift calendars, planned downtime,
    and operating-hour meters are not modelled.

## Access and interface

33. **PIN-only login for the demo.** The four sample PINs are assumed unique
    (1111/2222/3333/4444). The login screen lists the four demo users and their
    PINs as shortcuts for assessment; this is not production authentication.
    Sessions expire after 12 hours; cookies are HttpOnly and SameSite=Lax, not
    Secure because the brief specifies plain HTTP on a LAN.
34. **No CSRF tokens, rate limiting or account lockout.** Out of scope for the
    90-minute LAN slice; SameSite=Lax mitigates cross-site POSTs in modern
    browsers. No TLS termination is included.
35. **Role boundaries:** technician and reliability engineer may report a
    breakdown; only the technician moves WO status; technician or storekeeper
    may issue spares; only the approver decides PRs; only the storekeeper
    receives stock. Every logged-in role can read plant data.
36. **Robustness limits:** JSON bodies are capped at 256 KB; qty is an integer
    from 1 to 10,000; description is 1–500 trimmed characters. All dynamic text
    is HTML-escaped in the UI; the app does not use `innerHTML` with unescaped
    user input.
37. **Seed clock vs. PR timestamps:** initial PRs/notifications are timestamped
    at the scenario start `2026-11-10T02:45:00+05:30`; they are created only
    when the database is first initialised, never on every restart.

## Runtime and delivery

38. **Docker is not used.** Node 24 built-ins make the app zero-dependency and
    trivially runnable with `node server.js`. Consequently no Compose file is
    provided (the brief marks it optional and only required if Docker is used).
39. **SQLite is the single persistence boundary.** Back up or reset the demo by
    copying/deleting `data/maintenance.db` (plus `-wal`/`-shm` files while the
    server is stopped). One Node process owns the database; WAL and
    `busy_timeout` allow short concurrent reads but horizontal scaling is out of
    scope.
40. **No final AI-authorship-protected reflection is generated by the AI.** The
    required final typed write-up must be written by the candidate in their own
    words; this repository only contains the engineering artifacts and notes
    intended to support that write-up.
