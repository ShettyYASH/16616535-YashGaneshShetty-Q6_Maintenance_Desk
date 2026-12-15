# REQUIREMENTS CHECKLIST ? Q6 Maintenance Desk

Source: `Q6 Maintenance Desk Candidate Brief.pdf` (`C:\Users\Hp\Downloads\Q6 Maintenance Desk Candidate Brief.pdf`), 3 pages.
Status: **SCOPE APPROVED (Prompts 003/004); implementation audit corrections complete.**
All items below were reviewed against the implementation. Requirement IDs remain
stable for traceability; PENDING items are limited to candidate-owned actions.

## Completion snapshot (after Prompt 004 corrections)

| Area | IDs | Status | Evidence / remaining notes |
|---|---|---|---|
| Session workflow & docs | SW-01..SW-16 | **Done / candidate actions pending** | Docs committed before code; small commits after verified identity; README written; prompts 001?004 logged. SW-14/15 final candidate-authored reflection still pending (must not be AI-generated). |
| Users, PINs, auth | AC-01..AC-05 | **Done** | Four demo PINs/roles seeded and browser/tests verified; RBAC per approved A-01. |
| Sample data/entities | DM-01..DM-14 | **Done** | Seed data and inferred values (WO-401 bearing, M07 08:00, clock) documented in ASSUMPTIONS. |
| Work-order lifecycle | WO-01..WO-07 | **Done** | Approved Q-03 transitions enforced; timestamped events; browser + 13 domain tests. WO-07 30-second goal not timed. |
| Emergency preemption | EM-01..EM-07 | **Done** | Latest-due PM first (M09 before M01), partial takes, atomic notifications; Option A limitation wording fixed (Q-12). |
| Stock invariants | INV-01..INV-07 | **Done** | Generated available + CHECKs; 21 tests pass incl. parallel last-unit contention; temp-DB persistence audit passed. |
| Purchase requisitions | PR-01..PR-05 | **Done** | Q-05/Q-09 workflow; initial PRs; latch + partial unique index; parallel threshold race test passes; browser approve/receive verified. |
| MTTR / MTBF | MET-01..MET-10 | **Done** | Q-04 formulas; PM excluded; open WO-401 in MTBF only; per-asset evidence + definitions in UI; metric tests pass. |
| Runtime/persistence | RUN-01..RUN-07 | **Done** | `node server.js` on LAN :8080; in-app browser verified at localhost:8080; SQLite persists across close/reopen (temp audit). Push not yet done. |
| UI/UX | UI-01..UI-03 | **Done (time-boxed verification)** | All five views and four roles exercised in Chromium for core flows. Not exhaustive mobile/cross-browser testing; 30s goal unmeasured. |
| API/backend/testing | API-01..API-02, TEST-01..TEST-03 | **Done** | `node --test` ? 21 passed, 0 failed; API includes parallel PR/stock races, RBAC and preemption flow. |
| Evaluation/submission | EVAL-01..EVAL-07 | **Partly pending candidate** | Must run, docs, tests, commits done. The GitHub repository is required to be **PUBLIC** and is correctly public (candidate correction, Prompts 005/006). Divergent local/remote histories are reconciled by merge commit `6c736c8`, preserving `90f314b`, the remote README heading and all local commits/files. Normal push awaits separate explicit candidate approval (no force-push). Final reflection is candidate-owned. |
| Current gate rules | GATE-01..GATE-07 | **Done** | Only OpenCode used; brief untouched; PROMPTS chronological; no implementation before audit; no push. |

## Decisions recorded (Q-01..Q-14)

- **Q-01 keep & audit; Q-02..Q-09 approved; Q-10/Q-13 Git details:** old commits untouched, no placeholder identity for new commits, remote verified read-only, no push, no force-push.
- **Q-12 approved Option A:** AT_RISK PMs remain flagged after stock replenishment; notification/UI wording corrected; no re-reservation feature; regression test added.
- **Q-14 approved** corrections and implementation in priority order; backend business rules preserved; README created.

## How to read this checklist

- **E** = explicit requirement stated in the brief.
- **Q** = open design question in the brief; all Q-01..Q-14 now answered and recorded in `ASSUMPTIONS.md` / `DECISIONS.md`.
- **A** = assumption/proposed extension **not stated in the brief**; approved by candidate (see ?14).
- **GATE** = working rule from user prompts, not from the PDF.
- The brief deliberately does not give a feature checklist, API contract, schema, UI design or test plan; those are proposed in `DESIGN.md` and marked `A`.
- Historical sections ?14??17 preserve the Phase 1 analysis; ?16 "current condition" reflects the earlier audit snapshot (superseded by the snapshot above).

---

## 1. Session workflow, documentation and submission (SW)

| ID | Requirement | Type | Source | Verification / evidence |
|---|---|---|---|---|
| SW-01 | Read the conflicting stakeholder notes carefully before writing code; identify the conflicts. | E | §A "Think First" | Design doc names the three conflicts and the four open design questions. |
| SW-02 | Write `DESIGN.md` (1–2 pages) and `ASSUMPTIONS.md` **before** application code. | E | §A | Dated design git commit exists before any code commit. |
| SW-03 | Commit `DESIGN.md` and `ASSUMPTIONS.md` to the **public GitHub repo before committing any application code** (repository is required to be PUBLIC; candidate correction, Prompts 005/006). | E | §A + Prompt 005/006 | Root commit contains docs only; local docs precede code commits. |
| SW-04 | Build the whole system from scratch: API, data model, and how to run it; brief is the only input. | E | §A "Build From Scratch" | No starter app reused; schema/API written in repo. |
| SW-05 | Treat every invariant as something our implementation gets right from the start, not a pre-seeded bug to fix. | E | §A | Invariants enforced in code/DB from the initial schema; tests cover them. |
| SW-06 | Complete the assessment within **90 minutes total**. | E | §A | Time-boxed plan; no scope creep. |
| SW-07 | Docker is optional; chosen runtime must run; write **exact start steps in `README.md`**. | E | §A + header | README commands tested on a clean start. |
| SW-08 | Log **every raw AI prompt** (including failed attempts) chronologically in `PROMPTS.md`; mandatory artifact; missing = incomplete. | E | §A "Smart AI Usage" | `PROMPTS.md` contains Prompt 001, Prompt 002, and every later prompt verbatim. |
| SW-09 | Commit to Git regularly in small, meaningful increments — not one large commit at the end. | E | §A | Commit log shows incremental docs, backend, frontend, tests, README. |
| SW-10 | `DECISIONS.md` top summary with **What works / What partly works / What I did not do**. | E | §A "Honest Decision Log" | Top of `DECISIONS.md` has all three headings and truthful status. |
| SW-11 | `DECISIONS.md` ADR records containing **Decision / Alternatives / Why / Revisit if**. | E | §A | Each ADR has all four fields. |
| SW-12 | `DECISIONS.md` section **Where the AI was wrong and how I caught it**. | E | §A | Section present with concrete entries (or explicit "none found" after review). |
| SW-13 | Evaluator may ask mid-assessment questions; answer in own words. | E | §A | Candidate handles live questions; AI does not script deceptive answers. |
| SW-14 | Final submission includes code, `PROMPTS.md`, and a short typed document explaining design choices, trade-offs, and where the AI tool helped or misled. | E | §A "Final Submission" | Final deliverable checklist. |
| SW-15 | Final typed document is written by the candidate in their own words; must not be AI-generated; run through AI-authorship check. | E | §A | Candidate authors it; AI does not generate it. |
| SW-16 | Required root artifacts: `README`, `DESIGN`, `ASSUMPTIONS`, `DECISIONS`, `PROMPTS`; Compose file only if Docker is used. | E | Header table | All five docs exist at repo root; no Compose file if Docker is not used. |

---

## 2. Users, roles and authentication facts (AC)

| ID | Requirement | Type | Source | Notes |
|---|---|---|---|---|
| AC-01 | User **Arun**, PIN `1111`, role `technician`. | E | Known Plant Facts | Night-shift maintenance technician. |
| AC-02 | User **Priya**, PIN `2222`, role `reliability_eng`. | E | Known Plant Facts | Needs MTTR/MTBF and AT_RISK alerts. |
| AC-03 | User **Mohan**, PIN `3333`, role `storekeeper`. | E | Known Plant Facts | Owns inventory integrity and low-stock PR alerts. |
| AC-04 | User **Plant Manager**, PIN `4444`, role `approver`. | E | Known Plant Facts | Permission details are **not** specified → A-01, A-02. |
| AC-05 | The four users are identified by the listed 4-digit PINs. | E | Known Plant Facts | Session handling, cookie format and logout are **not** specified → A-11. |

> **Gap:** The brief gives role names but no per-action permission matrix. Any matrix is assumption A-01 and needs approval.

---

## 3. Data requirements and entities (DM)

### 3.1 Assets and PM schedules (sample data that must be represented)

| ID | Requirement | Type | Source |
|---|---|---|---|
| DM-01 | **M01** — VMC-850 (Cell 1), Tier-1 (Bottleneck), next PM due `2026-11-11 08:00`, required PM spare `SP-BRG-6205` qty 2, status `RUNNING`. | E | §D |
| DM-02 | **M05** — 5-Axis Mill (Cell 2), Tier-1 (Bottleneck), next PM due `2026-11-15 08:00`, required PM spare `SP-BELT-HTD` qty 1, status `BREAKDOWN` (Open `WO-401`). | E | §D |
| DM-03 | **M07** — Surface Grinder (Cell 2), Tier-2, next PM due `2026-11-09` (**OVERDUE**), required PM spare `SP-FILT-10U` qty 1, status `RUNNING`. Time of day is not given → A-07. | E | §D |
| DM-04 | **M09** — Boring Mill (Cell 3), Tier-1 (Bottleneck), next PM due `2026-11-12 06:00`, required PM spare `SP-BRG-6205` qty 1, status `RUNNING`. | E | §D |

### 3.2 Spares and PM reservations

| ID | Requirement | Type | Source |
|---|---|---|---|
| DM-05 | **SP-BRG-6205** — Spindle Angular Bearing; `on_hand=3`, `reserved=3` (2 for M01 PM, 1 for M09 PM), `available=0`, `reorder_point=4`, `unit_cost=Rs 8,500`. | E | §D |
| DM-06 | **SP-BELT-HTD** — Timing Drive Belt; `on_hand=2`, `reserved=1` (for M05 PM), `available=1`, `reorder_point=2`, `unit_cost=Rs 3,200`. | E | §D |
| DM-07 | **SP-FILT-10U** — Hydraulic Filter 10-Micron; `on_hand=6`, `reserved=1` (for M07 PM), `available=5`, `reorder_point=3`, `unit_cost=Rs 1,450`. | E | §D |
| DM-08 | **SP-COOL-20L** — Synthetic Coolant Drum; `on_hand=1`, `reserved=0`, `available=1`, `reorder_point=3`, `unit_cost=Rs 4,800`. | E | §D |
| DM-09 | `available = on_hand - reserved` must hold for every spare record. | E | §D + Known Plant Facts |
| DM-10 | "Today" for the sample is **2026-11-10 IST**, which fixes whether PMs are due/overdue. | E | §D |

### 3.3 Work-order history (sample records)

| ID | WO | Asset | Type | Reported | Started | Resolved | Status | Type/Source |
|---|---|---|---|---|---|---|---|---|
| DM-11 | WO-398 | M01 | BREAKDOWN | 2026-11-02T03:10+05:30 | 2026-11-02T03:40+05:30 | 2026-11-02T06:10+05:30 | CLOSED | E, §D |
| DM-12 | WO-399 | M01 | PM | 2026-11-05T08:00+05:30 | 2026-11-05T08:15+05:30 | 2026-11-05T09:45+05:30 | CLOSED | E, §D |
| DM-13 | WO-400 | M05 | BREAKDOWN | 2026-11-06T11:00+05:30 | 2026-11-06T11:15+05:30 | 2026-11-06T14:15+05:30 | CLOSED | E, §D |
| DM-14 | WO-401 | M05 | BREAKDOWN | 2026-11-10T02:15+05:30 | 2026-11-10T02:30+05:30 | null | WAITING_FOR_PARTS | E, §D |

### 3.4 Proposed data model (not prescribed by the brief — approval needed)

The brief specifies the fields above but **not** a schema. Proposed entities in `DESIGN.md` §3:
users, sessions, assets, spares, PM schedules, PM reservations, work orders, work-order status events, spare consumptions, preemptions, purchase requisitions, notifications, activity log, metadata/sequences.
A-04/A-05/A-10/A-11/A-13 describe the fields added beyond the sample.

---

## 4. Work-order lifecycle (WO)

| ID | Requirement | Type | Source |
|---|---|---|---|
| WO-01 | Lifecycle states exist: `OPEN`, `IN_PROGRESS`, `WAITING_FOR_PARTS`, `RESOLVED`, `CLOSED`. | E | Known Plant Facts |
| WO-02 | Flow: `OPEN -> IN_PROGRESS <-> WAITING_FOR_PARTS -> RESOLVED -> CLOSED`. The exact reading of the arrow after `WAITING_FOR_PARTS` is ambiguous (can `WAITING_FOR_PARTS -> RESOLVED` directly?) → Q-03. | E + Q | Known Plant Facts |
| WO-03 | Work orders have a type: planned `PM` vs unplanned `BREAKDOWN` (evidenced by sample history). | E | §D |
| WO-04 | Record a timestamp at **every** transition. | E | Known Plant Facts |
| WO-05 | Use transition timestamps to break repair time into **wrench time** vs **waiting for parts** time. | E | Known Plant Facts + Priya |
| WO-06 | The four sample work orders exist with their exact IDs, assets, types, timestamps, statuses (see DM-11..14). | E | §D |
| WO-07 | Opening/logging a work order must be fast for a night-shift technician (Arun: "log it in 30 seconds") — usability goal, not a quantified SLA. | E (goal) | Arun memo |

> **Gap:** Who may create/transition/close work orders and which fields a new work order captures are not specified → A-01, A-05.

---

## 5. Emergency spare issue and PM preemption (EM)

| ID | Requirement | Type | Source |
|---|---|---|---|
| EM-01 | Resolve Arun's 2 AM case: M05 breakdown needs `SP-BRG-6205` when `on_hand=3`, `reserved=3`, `available=0` (3 bearings physically present, reserved for routine PMs). Must not dead-end at "Available = 0" if policy allows preemption. | E + Q | Arun + §C Q1 |
| EM-02 | Decide **which** reserved PM loses its bearing if emergency preemption is allowed — M01's PM tomorrow vs M09's PM in 2 days — and justify the rule. | Q | §C Q2 |
| EM-03 | If a scheduled PM loses its reserved bearing to an emergency breakdown, **flag it `AT_RISK` immediately** — never silently let the PM fail. | E | Priya |
| EM-04 | Notify **Priya and Mohan atomically** when that happens (notification and state changes must not partially apply). | E + Q | Priya, Mohan, §C Q2 |
| EM-05 | Any emergency preemption must preserve the stock invariant and must not double-claim a physical bearing. | E | Known Plant Facts + Mohan |
| EM-06 | Tier-1 bottleneck urgency (M05 losing Rs 40,000/hour) is the business driver for prioritizing the emergency path. | E (context) | Arun |
| EM-07 | The affected PM and the work order that took the bearing must be identifiable so the loss is traceable. | Implied by Q2 | §C Q2 |

> **Not specified:** preemption order/tie-breaks, partial preemption, consent/override step, notification channel, recipient list beyond Priya + Mohan, and whether all spare issues can preempt. Proposed in A-04, A-03.

---

## 6. Stock invariants and inventory integrity (INV)

| ID | Requirement | Type | Source |
|---|---|---|---|
| INV-01 | At all times, `on_hand >= 0`. | E | Known Plant Facts + Mohan |
| INV-02 | At all times, `reserved >= 0`. | E | Known Plant Facts |
| INV-03 | At all times, `available = on_hand - reserved >= 0`. | E | Known Plant Facts |
| INV-04 | Never let two work orders claim the same physical bearing simultaneously. | E | Mohan |
| INV-05 | Taking a spare must update stock (today spares "disappear without updating stock"). | E | §B narrative |
| INV-06 | The "two technicians consume the last two filters concurrently" scenario must be handled safely (no negative stock / no duplicate claim). | E + Q | §C Q4 |
| INV-07 | Stock and all other DB state must survive server restarts. | E | Prakash |

---

## 7. Purchase requisitions and reorder alerts (PR)

| ID | Requirement | Type | Source |
|---|---|---|---|
| PR-01 | Whenever **free stock** drops at or below `reorder_point`, automatically generate a Purchase Requisition (PR) alert. | E | Mohan |
| PR-02 | Generate the PR **once** for the same low-stock item; do not spam multiple PRs (e.g. 10 PRs). | E | Mohan |
| PR-03 | Prevent duplicate PR alerts when two technicians consume the last two filters **concurrently**. | E + Q | §C Q4 |
| PR-04 | The threshold condition is on free stock (`available`), not total on-hand. | E | Mohan wording "free stock" |
| PR-05 | Low-stock alerting must stay correct under the stock invariant (available cannot go negative). | E (implied) | Known facts |

> **Not specified:** PR contents/numbering, requested quantity, price, approval/receipt workflow, who receives the alert, whether initial low-stock items at "today" get PRs immediately, and when a new PR is allowed after one closes. Proposed in A-02, A-10; initial state is Q-05.

---

## 8. Reliability metrics — MTTR, MTBF and wrench/wait split (MET)

| ID | Requirement | Type | Source |
|---|---|---|---|
| MET-01 | Compute accurate **MTTR per machine**. | E | Priya + Glossary |
| MET-02 | Compute accurate **MTBF per machine**. | E | Priya + Glossary |
| MET-03 | **Do NOT include Planned PMs** in MTTR or MTBF — only unplanned breakdowns. | E | Priya |
| MET-04 | Separate **wrench time** from **waiting for parts** time so Priya can tell whether maintenance is slow or stores is out of stock. | E | Priya |
| MET-05 | Compute MTTR/MTBF correctly when WO-399 is a Planned PM and WO-401 is still OPEN (`WAITING_FOR_PARTS`). | E + Q | §C Q3 |
| MET-06 | MTTR definition: average elapsed time to restore a failed machine to operational state after an unplanned breakdown. | E | Glossary |
| MET-07 | MTBF definition: average operating time between consecutive unplanned breakdowns of an asset, excluding scheduled PM. | E | Glossary |
| MET-08 | Metrics reported per machine/asset (M01, M05, M07, M09). | E | Priya + §C Q3 |
| MET-09 | Wrench/wait breakdown must be derivable from the lifecycle transition timestamps. | E | Known Plant Facts |
| MET-10 | Sample acceptance anchors: WO-398 report→resolve = 3h; WO-400 report→resolve = 3h15m; WO-399 is PM and excluded; WO-401 has no resolved timestamp and is open. | Derived from E | DM-11..14 |

> **Not specified:** whether MTTR starts at reported or first start; whether WAITING_FOR_PARTS is inside MTTR or corrected out; whether open breakdowns count in MTBF; plant-level aggregation; rounding; null vs zero. Proposed in A-08; open in Q-04.

---

## 9. Runtime, persistence and deployment (RUN)

| ID | Requirement | Type | Source |
|---|---|---|---|
| RUN-01 | Runs on **one LAN server**. | E | Prakash |
| RUN-02 | Shop-floor browsers reach it at `http://localhost:8080` (server listens on port 8080). | E | Prakash |
| RUN-03 | **Docker is optional**; any runtime/stack is allowed. If Docker is used, Compose file is a root artifact; if not, README must give exact run steps. | E | Header + §A |
| RUN-04 | Must **survive restarts** with persistent DB state. | E | Prakash |
| RUN-05 | Whole system built from scratch: API, data model, how to run it. | E | §A |
| RUN-06 | LAN-only operation; no remote/cloud dependency is required by the brief (internet-free operation is proposed A-19). | E/Q | Header + Prakash |
| RUN-07 | Backend/full-stack/systems engineering target; stack is unrestricted ("Any Stack"). | E | Header |

> **API note:** The brief gives **no** endpoint list, HTTP methods, payload contract, auth header/cookie format, error schema, or API framework. Any REST endpoints in `DESIGN.md` are proposed (not extracted requirements).
> **UI note:** The brief gives **no** page list, visual style, modal flow or responsive requirement. Only browser access at `:8080` and the 30-second logging goal are explicit.

---

## 10. UI / UX requirements (UI)

| ID | Requirement | Type | Source |
|---|---|---|---|
| UI-01 | Technicians open the system in shop-floor browsers at `http://localhost:8080`. | E | Prakash |
| UI-02 | Logging an emergency spare/work order should be quick enough for Arun's "30 seconds" expectation. | E (goal) | Arun |
| UI-03 | No visual design, layout, navigation, chart, mobile or accessibility spec is given in the brief; all such choices are proposed in A-12. | Clarification | Brief absence |

---

## 11. API, backend and testing requirements (API/TEST)

| ID | Requirement | Type | Source |
|---|---|---|---|
| API-01 | We must design and build the API and data model ourselves from scratch. | E | §A |
| API-02 | Backend must enforce all invariants/rules above under concurrent requests (the two-filter race and double-claim scenario are explicit). | E | §C Q4 + Mohan |
| TEST-01 | No test framework, coverage target or test-file format is prescribed by the brief. | Clarification | Brief absence |
| TEST-02 | Demonstrate that invariants and concurrency rules hold (not merely claim them): stock never negative, no double-claim, no duplicate PR under concurrent consumption, atomic preemption, correct metric exclusions. | E (implied) / proposed verification | Brief invariants + §C |
| TEST-03 | Whatever is submitted **must run**, with exact README steps. | E | §A |

---

## 12. Constraints and evaluation criteria (EVAL)

| ID | Constraint / evaluation point | Type | Source |
|---|---|---|---|
| EVAL-01 | 90-minute overall limit. | E | §A |
| EVAL-02 | Public GitHub repository (candidate correction, Prompts 005/006); design docs committed before code; regular small commits; no force-push/overwrite. | E | §A + Prompt 005/006 |
| EVAL-03 | `PROMPTS.md` must be complete; a submission without it is treated as **incomplete**. | E | §A |
| EVAL-04 | Final typed write-up is checked for AI authorship; must be candidate-written. | E | §A |
| EVAL-05 | Evaluator may probe reasoning mid-assessment; candidate answers in own words. | E | §A |
| EVAL-06 | Submitted project must actually run at LAN `:8080` and persist across restarts. | E | Header + Prakash |
| EVAL-07 | No hidden pre-seeded bug may be left for the candidate to "fix"; system must satisfy invariants from the initial design. | E | §A |

---

## 13. Working rules from the current user instruction — approval gate (GATE)

| ID | Requirement | Type | Source |
|---|---|---|---|
| GATE-01 | Use **only OpenCode** to complete this project. | E | Prompt 002 |
| GATE-02 | Follow every requirement in the candidate brief; do not skip any task. | E | Prompt 002 |
| GATE-03 | Do **not** start coding immediately; first inspect the PDF and **all existing project files**. | E | Prompt 002 |
| GATE-04 | Do not assume requirements not mentioned in the brief; clearly identify assumptions. | E | Prompt 002 |
| GATE-05 | **Do not implement the application yet** and do not proceed to application coding without explicit user approval; stop and wait. | E | Prompt 002 |
| GATE-06 | Do not modify or delete the original candidate brief PDF. | E | Prompt 002 |
| GATE-07 | Prepare `DESIGN.md`, `ASSUMPTIONS.md`, `PROMPTS.md`, `DECISIONS.md`; report checklist, architecture, roadmap, files changed, and approval questions at the end. | E | Prompt 002 |

---

## 14. Assumptions and proposed features that need confirmation (A)

None of these is stated in the brief. They are proposals, currently implemented in whole or in part in the frozen codebase, and **not approved**.

| ID | Assumption / proposed extension | Where reflected | Status |
|---|---|---|---|
| A-01 | **Role permission matrix**: technician + reliability_eng create WOs; technician transitions WOs; technician/storekeeper issue spares; approver decides PRs; storekeeper receives stock; all roles view plant data. | `DESIGN.md` §4.5, `src/domain.js` | Needs approval (Q-06) |
| A-02 | **PR workflow beyond alerts**: PRs can be approved/rejected by `approver`, then received by `storekeeper`, adding stock. | `DESIGN.md` §4.2, code, tests | Needs approval (Q-05/Q-09) |
| A-03 | **Notifications**: persisted in-app notifications polled every ~4 s; no email/SMS/WebSocket; preemption notifies Priya + Mohan; PR creation notifies storekeeper + approver. | `DESIGN.md` §4.1–4.2, code | Needs approval (Q-08) |
| A-04 | **Preemption policy**: free stock first; only BREAKDOWN WOs with explicit `allow_preempt`; latest PM due first, then less-critical asset, then asset ID; partial takes allowed; all-or-nothing rollback; PM flagged AT_RISK when coverage < required. | `DESIGN.md` §4.1, code | Needs approval (Q-02) |
| A-05 | **WO creation/fields**: asset, type, description, optional needed spare + qty; at most one active BREAKDOWN per asset; new IDs continue from WO-402; actor recorded. | `DESIGN.md` §3–4, code | Needs approval |
| A-06 | **WO-401 needs 1 × `SP-BRG-6205`**: inferred from Arun's narrative; sample history has no needed-spare field. | `ASSUMPTIONS.md` #2, seed data | Needs approval (Q-07) |
| A-07 | **Seed interpretation**: M07 PM due at 08:00 IST; historical closed WOs have `closed_at = resolved_at`; seed descriptions/actors are display filler. | `ASSUMPTIONS.md` #4–6, `src/db.js` | Needs approval (Q-07) |
| A-08 | **Metric formulas**: MTTR = mean(`resolved_at - reported_at`) over resolved/closed BREAKDOWN WOs only; MTBF = mean consecutive `reported_at` gaps over BREAKDOWN WOs including open WO-401 (M05 = 87h15m); PM excluded; plant MTTR pools WOs; plant MTBF not averaged; insufficient data = null. | `DESIGN.md` §4.4, code | Needs approval (Q-04) |
| A-09 | **Scenario clock**: default plant time starts 2026-11-10 02:45 IST and advances with real elapsed time from a persisted anchor; `CLOCK_MODE=system` switches to host clock; timestamps stored UTC, shown IST. | `ASSUMPTIONS.md` #1, `src/clock.js` | Needs approval (Q-07) |
| A-10 | **PR mechanics**: trigger inside stock-issue transaction; episode latch (`low_stock_alerted`) + partial unique index for active PRs; qty = `max(reorder_point - available, 1)`; initial PRs on first boot for items already at/below reorder (`SP-BRG-6205`, `SP-BELT-HTD`, `SP-COOL-20L`); latch clears on receipt reaching reorder point or on rejection; no immediate auto-replacement PR; full receipt only; cost snapshot. | `DESIGN.md` §4.2, code, tests | Needs approval (Q-05) |
| A-11 | **Auth implementation**: PIN-only single-field login, scrypt hashes, random session tokens hashed in DB, HttpOnly SameSite=Lax cookie for 12h, login demo shortcuts exposing sample PINs, no CSRF tokens/rate limiting/TLS. | `DESIGN.md` §4.5, code, login HTML | Needs approval |
| A-12 | **UI scope/layout**: five-view SPA (Overview, Work Orders, PM Schedule, Spares & PRs, Reliability), notification bell, preemption preview modal, activity feed, master–detail WO view, responsive CSS, no CDN. | `DESIGN.md` §6, `public/` | Needs approval |
| A-13 | **Stock accounting model**: only PM schedules hold reservations; WOs claim at issue; issuing to WAITING_FOR_PARTS auto-resumes IN_PROGRESS, issuing to OPEN does not start it; needed spare is guidance, not a hard BOM gate. | `DESIGN.md` §4.1/4.3, code | Needs approval (Q-02/Q-03) |
| A-14 | **Runtime**: Node 24 built-ins (`node:http`, `node:sqlite`) + vanilla SPA + SQLite file; zero npm dependencies; no Docker/Compose. | `DESIGN.md` §2, `package.json` | Needs approval |
| A-15 | **PM status model**: `SCHEDULED` / `AT_RISK` / `COMPLETED`; `AT_RISK` means reservation coverage is below required qty; overdue is computed separately from due date; PM completion/execution out of scope. | `DESIGN.md` §3–4, code | Needs approval |
| A-16 | **Extra API surface**: REST endpoints listed in `DESIGN.md` §5, including issue preview, PR decisions/receipt, notification read, activity, health. | `DESIGN.md` §5, `src/http.js` | Needs approval |
| A-17 | **Scope exclusions**: no PM execution/completion, no multi-spare/BOM enforcement on WO, no email/SMS, no partial PR receipts, no editing/deleting history, no pagination, no multi-plant, no TLS, no Docker. | `DESIGN.md` §1 | Needs approval |
| A-18 | **30-second logging**: quick issue logging is supported through the UI modal/buttons but no explicit 30-second SLA/timer is implemented or tested. | `DESIGN.md` §6, UI | Needs approval / not measured |
| A-19 | **Offline/LAN assets**: app uses no CDN, external fonts or network resources so it works on an isolated LAN. | `public/`, `src/http.js` | Needs approval |

---

## 15. Questions requiring your approval before any coding proceeds (Q)

| ID | Blocking question | Proposed default (currently in frozen docs/code) | Why it matters |
|---|---|---|---|
| Q-01 | **Existing work:** earlier turns already produced backend code, tests, partial frontend and docs (uncommitted). Should I keep and audit that work, revise it after approval, or discard it and rebuild cleanly after your approval? | Keep frozen, audit against this checklist after approval; no changes until then. | The new instruction says "do not implement yet", but implementation already exists from earlier turns. |
| Q-02 | **Preemption policy:** allow a breakdown to preempt reserved PM stock? Order; partial takes; consent; all-or-nothing? | Free stock first; latest-due PM first (M09 before M01); less-critical tie-break; partial allowed; explicit confirm; only BREAKDOWN; all-or-nothing. | Directly answers the 2 AM M05 conflict; affects stock, PM and notifications. |
| Q-03 | **Lifecycle reading:** can `WAITING_FOR_PARTS` go directly to `RESOLVED`, or must it return to `IN_PROGRESS` first? Does issuing a spare auto-resume? | Only `WAITING_FOR_PARTS <-> IN_PROGRESS`; `RESOLVED` only from `IN_PROGRESS`; issuing to a waiting WO auto-resumes it. | Ambiguous arrow in the brief; affects wrench/wait time and tests. |
| Q-04 | **Metrics formulas:** confirm MTTR = reported→restored over resolved/closed breakdowns; MTBF = gaps between reported failures **including open WO-401**; plant MTTR pooled; plant MTBF omitted. | As A-08 (M05 MTBF = 87h15m; M01 MTBF = insufficient data). | Different valid definitions change all reliability numbers. |
| Q-05 | **PR scope and initial state:** keep PR approval/receipt workflow? Generate PRs at first boot for items already low (SP-BRG, SP-BELT, SP-COOL), or only on a subsequent drop? What clears the one-PR latch? | Full approval/receipt workflow; generate initial PRs at first boot; latch clears on receipt reaching reorder or rejection. | Affects approver/storekeeper features, initial PR list, and dedupe semantics. |
| Q-06 | **Role permissions:** approve the A-01 permission matrix? | See `DESIGN.md` §4.5. | Brief gives role names but no action permissions. |
| Q-07 | **Seed data assumptions:** WO-401 needs 1×SP-BRG-6205; M07 PM due 08:00 IST; closed sample WOs closed at resolved time; scenario clock starts 02:45 IST on 2026-11-10 and advances. | A-06/A-07/A-09. | Needed to make the sample story executable and metrics non-zero. |
| Q-08 | **Notifications:** in-app built-in notifications with polling only; preemption → Priya + Mohan; PR created → storekeeper + approver; approve/reject → storekeeper. | A-03. | Brief says "notify atomically" but not how or which channels. |
| Q-09 | **PR receipt/approval:** if kept, confirm only `approver` approves/rejects and only `storekeeper` receives full quantity into stock; no partial receipts. | A-02/A-10. | Not in brief; adds workflows/roles beyond explicit requirements. |
| Q-10 | **Repo/identity (resolved with correction):** the local repo had placeholder commits and no remote. Which identity/remote should be used? The GitHub repository is required to be **PUBLIC** and is correctly public (Prompts 005/006); use HTTPS + Git Credential Manager; old placeholder commits left unchanged; new commits use verified identity; normal push only after separate explicit approval. | Resolved per Q-10/Q-13 + Prompts 005/006. | Public repository is correct; no visibility change. |
| Q-11 | **Delivery boundaries:** may I create `README.md` during the build phase, and do you confirm the final reflection will be written by you (not by me)? | README written during build; candidate writes final reflection in own words. | README is a required artifact but was not in Prompt 002's documentation list; final write-up must be candidate-authored. |

---

## 16. Traceability to existing repository artifacts (for audit after Q-01)

| Area | Existing file(s) from earlier turns | Current condition (inspection) |
|---|---|---|
| Planning docs | `DESIGN.md`, `ASSUMPTIONS.md`, `DECISIONS.md`, `PROMPTS.md` | Committed in root commit `3ed7edd`; updated for approval gate by Prompt 002. |
| Requirements tracking | `REQUIREMENTS_CHECKLIST.md` | Created for Prompt 002. |
| Entry point / package | `server.js`, `package.json`, `.gitignore` | Present, uncommitted. |
| Backend core | `src/db.js`, `src/domain.js`, `src/http.js`, `src/auth.js`, `src/clock.js`, `src/errors.js` | Present, uncommitted; not yet re-verified in this approval phase. |
| Domain tests | `test/domain.test.js`, `test/helpers.js` | Present; 13 domain tests passed in the earlier turn (last recorded run), not re-run in this phase. |
| API tests | `test/api.test.js` | Present but never executed; expects `/app.js` static asset. |
| Frontend | `public/index.html`, `public/styles.css`, `public/favicon.svg` | Present, uncommitted. |
| Missing frontend runtime | `public/app.js` | **Absent** as of inspection; browser UI cannot function yet. |
| README | `README.md` | **Absent**; required artifact, planned for build phase. |
| Candidate-authored reflection | (separate final document) | **Not created by AI**; candidate must write it. |
| Docker/Compose | none | Not used; Compose file only required if Docker is used. |

---

## 17. What was found missing or oversized (gap summary)

1. `README.md` is missing (required root artifact) and `public/app.js` is missing (UI not runnable).
2. API tests are written but have not been run; they depend on the missing `public/app.js` for the static-asset test.
3. Code and tests are uncommitted; only the planning-doc root commit exists.
4. `DECISIONS.md` top summary still says "Pending implementation" even though partial code exists from earlier turns — needs truthful status (updated in this pass).
5. Several features in the existing code go beyond the brief's explicit text and are recorded as assumptions: role permission matrix, PR approve/reject/receive workflow, notifications channel, initial PRs, metric formulas, preemption ordering, scenario clock, five-view UI, demo PIN shortcuts.
6. Timeline risk: the brief's 90-minute limit versus work already spent; scope should be confirmed before continuing.
