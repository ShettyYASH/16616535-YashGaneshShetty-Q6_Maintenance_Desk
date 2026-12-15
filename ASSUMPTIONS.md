# ASSUMPTIONS

> **STATUS: APPROVED (Prompts 003/004).** The candidate approved Q-01..Q-11 in
> Prompt 003 and Q-12 (Option A) / Q-13 / Q-14 in Prompt 004. The numbered items
> below are the deliberate interpretations used by the implementation; where the
> brief was silent or ambiguous they remain assumptions, not brief facts. IDs
> A-01..A-19 and Q-01..Q-14 are tracked in `REQUIREMENTS_CHECKLIST.md`.

## Approval record

| Question | Decision |
|---|---|
| Q-01 | Keep the earlier frozen work; audit it against the checklist before modifying. Audit completed; corrections applied. |
| Q-02 | Approved emergency preemption policy: free stock first, latest-due PM first, less-critical tie-break, partial takes allowed, all-or-nothing, explicit consent, BREAKDOWN only. |
| Q-03 | Approved lifecycle: `OPEN ? IN_PROGRESS ? WAITING_FOR_PARTS ? RESOLVED ? CLOSED`; issuing to a waiting WO auto-resumes it. |
| Q-04 | Approved MTTR/MTBF formulas (A-08, items 26?32), with assumptions documented here and in the UI. |
| Q-05 | Approved duplicate-safe PR workflow, including initial PR reconciliation, approval/receipt, and episode latch rules. |
| Q-06 | Approved role permission matrix (A-01 / item 35). |
| Q-07 | Approved seed data assumptions; inferred values are recorded in items 1?7 and in `README.md`/`DESIGN.md`. |
| Q-08 | Approved persisted in-app notifications polled by the UI; no email/SMS/WebSocket. |
| Q-09 | Approved PR permissions: only approver decides, only storekeeper receives full quantity. |
| Q-10 | Git: use provided GitHub HTTPS URL + Git Credential Manager; leave existing commits `3ed7edd`/`c0cb9e0` unchanged; no placeholder identity for new commits; no push without explicit approval. |
| Q-11 | Candidate approved README creation; candidate writes the final reflection personally (not AI-generated). |
| Q-12 | **Option A approved:** AT_RISK PMs stay flagged after stock replenishment; no re-reservation feature. Notification/UI wording corrected to state this limitation explicitly. |
| Q-13 | GitHub repository is required to be **PUBLIC** and is correctly public (candidate correction, Prompts 005/006); no visibility change. Remote was verified read-only; its unrelated initial commit `90f314b` (with the remote `README.md` heading) and all local commits are preserved via unrelated-histories merge commit `6c736c8`. No force-push/overwrite; **no push yet** — separate explicit approval required. |
| Q-14 | Approved corrections and implementation; preserve backend rules; no optional redesign. |

**Inferred sample values and metric assumptions (approved, documented):**
scenario clock starts 2026-11-10 02:45 IST and advances from a persisted anchor;
WO-401 needs 1 ? `SP-BRG-6205`; M07 PM due 08:00 IST; historical closed WOs have
`closed_at = resolved_at`; MTTR is report-to-restore over resolved/closed
breakdowns; open WO-401 is excluded from MTTR but counts as a failure event for
MTBF; MTBF is per-asset and null when fewer than two breakdowns exist; plant MTTR
pools resolved breakdowns; initial PRs are raised at first boot for items already
at/below reorder point; PR receipt restores free stock but does not re-reserve an
AT_RISK PM.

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
