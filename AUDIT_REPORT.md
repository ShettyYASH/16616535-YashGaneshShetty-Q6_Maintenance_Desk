# AUDIT REPORT — Frozen implementation vs. approved checklist

Date: 2026-12-15
Phase: Post-approval audit (Prompt 003), **before any application code changes**
Scope: `server.js`, `package.json`, `src/`, `test/`, `public/`, and documentation
against `REQUIREMENTS_CHECKLIST.md` and the approvals in Prompt 003.

> **Status: AUDIT COMPLETE — implementation is still paused.** No application
> code, test, CSS, HTML or PDF file was modified in this pass. `PROMPTS.md` was
> updated (Prompt 003 logged) and this report was created. Git commits were
> **not** created because Q-10 says not to invent Git identity/remote details.

---

## 1. Commands executed and raw results

| Check | Command / method | Result |
|---|---|---|
| Domain tests | `node --test test/domain.test.js` | **13 passed, 0 failed** (approx. 3.15 s) |
| API tests | `node --test test/api.test.js` | **4 passed, 2 failed** (approx. 4.53 s) |
| Independent auth/logout/error audit | temp Node script against in-memory app | **13/14 checks passed**; only failure = `GET /app.js` returns 404 |
| Persistence across close/reopen | temp SQLite file, issue+preempt, close app, reopen | **PASS**: WO-401 `IN_PROGRESS`, BRG stock `[2,2,0]`, PM-M09 `AT_RISK` all persisted |
| Server entrypoint | spawned `node server.js` on `127.0.0.1:18081` with temp DB | **Starts**; `/api/health` 200; `/` 200; `/app.js` **404**; startup log correct |
| DB integrity | `PRAGMA integrity_check`, `PRAGMA foreign_key_check` | `ok`; no FK violations; 14 tables + 6 indexes present |
| Static CSS check | brace count on `public/styles.css` | balanced: 636 `{` / 636 `}`; no external URLs in `index.html`; 4 demo PIN buttons present |
| Negative validation probes | negative/huge qty, unknown WO, empty asset, 501-char description, invalid PR transition | all rejected with correct 400/404/409 codes; bad requests did not create work orders |

---

## 2. Requirement gaps register

| Audit ID | Checklist refs | Severity | Gap found | Evidence | Required correction |
|---|---|---|---|---|---|
| **AUD-01** | UI-01, A-12, SW-07, EVAL-06 | **Blocker** | **Browser UI cannot function: `public/app.js` is missing.** HTML/CSS shell loads, but the script tag `/app.js` returns 404. No login handler, API client, role-aware views, WO master–detail, issue/preview modal, PM/stock/PR/reliability rendering, notification polling or toasts exist. | `GET /app.js` → `404 {"error":{"code":"NOT_FOUND","message":"Static asset app.js is missing."}}`; `Test-Path public/app.js` → `False`; failing API test line 26. | Implement `public/app.js` against the existing HTML IDs/CSS classes and API contract; verify all five approved views and four roles in a real browser. |
| **AUD-02** | SW-07, SW-16, EVAL-06 | **Blocker (submission)** | **`README.md` is missing** (required root artifact with exact run steps). | `Test-Path README.md` → `False`. | Create `README.md` in build phase (Q-11 approved): prerequisites, exact `node server.js` command, URL `:8080`, env vars, reset steps, demo PINs, walkthrough, tests, limitations. |
| **AUD-03** | EM-03, A-10, A-15, A-02 | **Major (behaviour/promise mismatch)** | **Notification promises an action that does not exist:** preemption notification says `"Re-reserve or raise a new PR before the PM is due."` There is no endpoint/UI action to re-reserve stock for an `AT_RISK` PM, and receiving the PR does not clear `AT_RISK`. After PM-M09 is preempted and PR-1001 for BRG is approved + received, stock is `on_hand=6, reserved=2, available=4`, yet PM-M09 remains `AT_RISK` with `reserved_qty=0`, `shortfall=1` and no path to recover. | `src/domain.js:929`; audit output: `{"stock":[6,2,4],"pmM09":{"status":"AT_RISK","reserved_qty":0,"qty_required":1,"shortfall":1,...}}`; active reservations only M01 ×2. | **Decision required (see §5, Q-12).** Either (a) minimal: correct notification/UI wording and document that replenishment does not auto-recover an AT_RISK PM and no re-reservation exists in this slice; or (b) approved enhancement: add `re-reserve from free stock` action for AT_RISK PMs (endpoint + role + UI + tests), returning PM to `SCHEDULED` when coverage is full. Do not add (b) without approval. |
| **AUD-04** | TEST-02, TEST-03 | **Test defects (2 failures)** | `test/api.test.js` has two test-side defects; no product logic bug was found behind them. API test run: 4 pass, 2 fail. Details in §3. | See §3. | Fix test expectations only: (1) static test blocked until AUD-01 adds `app.js`; (2) notification counts in RBAC test: `3→4`, `2→3`, `2→3`. Then re-run full suite. |
| **AUD-05** | SW-02 | **Major (artifact spec)** | **`DESIGN.md` violates the brief's "1–2 pages" limit.** It is 266 lines / ~2,655 words / 18.7 KB (plus approval-gate notes), far longer than 2 pages. | Word/line count on `DESIGN.md`. | Condense `DESIGN.md` to a 1–2 page core (~700–1,000 words): problem, scope, architecture, invariant, key flows, metric formulas, tradeoffs. Keep long tables/evidence in `REQUIREMENTS_CHECKLIST.md` / `DECISIONS.md` / audit report, with links. |
| **AUD-06** | SW-10, SW-11, SW-12, Q-04, Q-07 | **Major (docs consistency)** | **Docs still say "PLANNING GATE — awaiting approval" after Prompt 003 approvals; checklist says every item OPEN.** The approved decisions, inferred sample values and metric assumptions need a clear approved status so the decision log is honest and current. | Headers in `DESIGN.md`, `ASSUMPTIONS.md`, `DECISIONS.md`; `REQUIREMENTS_CHECKLIST.md` opening status. | After audit sign-off: record Q-01..Q-12 decisions in `DECISIONS.md`; set docs status "Scope approved (Prompt 003); audit corrections in progress"; add status/traceability column to checklist; keep inferred values explicit per Q-04/Q-07. |
| **AUD-07** | SW-09, EVAL-02, SW-03, Q-10 | **Major (Git process)** | Application code/tests/public assets are **all untracked** (`package.json`, `server.js`, `src/`, `test/`, `public/`); only two docs commits exist (`3ed7edd`, `c0cb9e0`). Requirement SW-09 (regular small commits) is not yet satisfied. Both existing commits use placeholder identity `Candidate <candidate@example.local>`, and no remote exists. Q-10 forbids inventing real identity/remote. `PROMPTS.md` change (Prompt 003) and this report are uncommitted. | `git status --short`; `git log --format='%h %an <%ae> %s'`. | Provide actual Git author name/email + GitHub remote (repository required PUBLIC per candidate correction, Prompts 005/006); verify remote connection (e.g., `git ls-remote`). Then commit in small increments: audit/docs, backend schema+domain, HTTP/auth, tests, frontend, README. Old placeholder commits left unchanged; new commits use verified identity. |
| **AUD-08** | TEST-02, TEST-03, UI-02, A-18 | **Verification gap** | No automated or manual browser verification exists (consequence of AUD-01). No end-to-end check of role-aware views, issue preview modal, notifications polling, responsive layout; 30-second logging goal is not measured. | No UI test; `public/app.js` absent. | After implementing UI: browser smoke-test each role (Arun preemption flow, Priya metrics/AT_RISK, Mohan stock/PR, Manager approve), verify network/cookies, layout at desktop/mobile widths, notification arrival, and record manual timing note for logging flow. |
| **AUD-09** | SW-08 | **Process correction (done this pass)** | `PROMPTS.md` was missing Prompt 003; it now includes it verbatim. Any future raw prompt must be appended before continuing. | `PROMPTS.md` updated. | None remaining now; keep chronological logging. |
| **AUD-10** | TEST-02, RUN-04, SW-08 | **Coverage gap** | Automated suite lacks: restart/persistence test (only manual temp-DB audit passed), session expiry test, HTTP coverage for logout/me/PR reject (logout/me verified only by temp audit script), UI tests. | Test inventory + audit script. | Add automated persistence test (temp file DB across two `createApp` instances) and ensure passing API suite covers logout/me; PR reject has domain coverage (HTTP optional). UI test depends on AUD-01. |

---

## 3. Test failures in detail

### Failure 1 — `static app, health, PIN login, session cookie, /me and logout` (`test/api.test.js:26`)

```
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
404 !== 200
at test/api.test.js:26:12
```

- **Cause:** `const js = await fetch(`${ctx.base}/app.js`); assert.equal(js.status, 200);` — file is absent (AUD-01). The test aborts at line 26, so its later auth/logout/error assertions were not reached.
- **Independent verification of the skipped assertions (temp audit script, all passed):**
  - health 200; unauthenticated `/api/assets` → 401; `/api/auth/me` → 401
  - bad PIN and malformed PIN → 401 `INVALID_PIN`
  - login sets cookie attributes (`HttpOnly`, `SameSite=Lax`, `Max-Age=43200`)
  - `/api/auth/me` returns correct user; logout 200 with `Max-Age=0`; `/me` after logout → 401
  - invalid JSON → 400 `INVALID_JSON`; wrong content type → 415 `UNSUPPORTED_MEDIA_TYPE`
  - `/` → 200 HTML; `/styles.css` → 200; `/app.js` → 404 (only failure)
- **Required correction:** implement `public/app.js` (AUD-01); no change needed to this test's expectations.

### Failure 2 — `server-side role gates reject forbidden actions without side effects` (`test/api.test.js:149`)

```
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
4 !== 3
at test/api.test.js:149:12
```

- **Cause:** Earlier in the same test the manager approves `PR-1001`. By the approved rules, approval legitimately adds one `PR_APPROVED` notification for Mohan, so his unread count is **4** (3 seeded `LOW_STOCK_PR` + 1 `PR_APPROVED`), not 3.
- **Same stale count affects later assertions in this test:**
  - line 156: after marking one notification read, unread is **3**, not 2.
  - line 159: `read-all` updates **3** notifications, not 2.
- **Measured:** `Mohan unread before approval=3, after approval=4, PR_APPROVED notifications=1`; `after read-one unread=3; read-all updated=3; final unread=0`.
- **Required correction (test only):** change expected counts at lines 149, 156, 159 to `4`, `3`, `3` (optionally assert the `PR_APPROVED` notification exists). Product behavior is consistent with the approved notification rules and the passing PR lifecycle tests.

### Tests not failing but worth noting
- 4 remaining API tests pass: demo preemption + metrics flow, parallel last-unit contention, parallel SP-FILT reorder-threshold duplicate-PR prevention, and HTTP PR approve/receive + new episode.
- 13 domain tests pass, including preemption order/partial takes, rollback, lifecycle durations, PR latch/rejection/receipt and WO-401 metrics update.

---

## 4. Checklist coverage summary (audit view)

| Area | Backend/API status | UI status | Audit note |
|---|---|---|---|
| Stock invariants (INV-01..07) | Implemented and tested (DB CHECK/generated column, serialized transactions, parallel contention test passes) | UI to display (missing) | No backend defect found. |
| Work-order lifecycle & durations (WO-01..07) | Implemented and tested per approved Q-03 | Missing | No backend defect found. |
| Emergency preemption & atomic notifications (EM-01..07) | Implemented and tested per approved Q-02/Q-08; notification text issue AUD-03 | Missing | No defect in preemption/notifications themselves; only recovery wording/feature gap. |
| PR dedupe + approve/receive/reject (PR-01..05, Q-05/Q-09) | Implemented and tested; parallel FILT test passes; initial PRs seeded; receipt latch verified | Missing | No backend defect found. |
| MTTR/MTBF & wrench/wait split (MET-01..10) | Implemented and tested per approved Q-04 | Missing | Docs need metric assumptions clear (AUD-05/06). |
| Auth & RBAC (AC-01..05, Q-06) | Verified by passing flow tests + temp audit script; all role gates in test pass up to notification count assertion | Missing | Tests need count fix (AUD-04); demo PIN shortcuts/session assumptions remain as documented. |
| Runtime/persistence (RUN-01..07) | Server starts; SQLite persists across reopen (temp audit); port 8080 default path not launched in audit (tested on 18081) | Browser shell only | Need README + final `localhost:8080` smoke test. |
| Sample data assumptions (DM-01..14, Q-07) | Seeded per approved assumptions; initial PRs for BRG/BELT/COOL; clocks/values verified in seed test | UI missing | Keep inferred values explicitly documented in final docs. |
| Documentation/submission (SW-01..16) | Docs commit before code; PROMPTS now 001–003 | — | AUD-02 README, AUD-05 DESIGN length, AUD-06 statuses, AUD-07 code commits/identity/remote. |
| Final candidate reflection (SW-14/15) | Not created | — | Must be written by candidate; AI must not generate it. |

---

## 5. Decisions needed before corrections begin

### Q-12 — AT_RISK PM recovery after replenishment (from AUD-03)
Pick one:
- **Option A (minimal, recommended for brief compliance):** Change the notification text and UI copy so they do not promise re-reservation; document clearly that `AT_RISK` is flagged immediately and stays open even after a PR is received, with no re-reservation action in this 90-minute slice. Add a test that the PM stays `AT_RISK` after PR receipt (so the limitation is explicit).
- **Option B (adds approved-by-you feature):** Add a re-reserve-from-free-stock action for `AT_RISK` PMs (new endpoint, UI button, role decision — e.g. storekeeper or reliability_engineer, tests, notifications). This goes beyond the original brief and approved Phase 1 scope, so it needs explicit approval and time-box check.

### Q-13 — Git identity, remote, and existing placeholder commits (from AUD-07 / Q-10)
Please provide:
1. `user.name` and `user.email` (or GitHub noreply email) for future commits;
2. public GitHub repository URL and auth method (HTTPS + Git Credential Manager; the repository is required to be **PUBLIC** per candidate correction, Prompts 005/006) so I can configure and verify the remote (e.g. `git ls-remote`), without pushing until you confirm;
3. whether the existing local commits `3ed7edd` and `c0cb9e0` (authored by placeholder `Candidate <candidate@example.local>`) should be re-authored to your identity before any push, or left unchanged.

### Q-14 — Proceed with corrections after this audit?
Proposed order once you approve Q-12/Q-13:
1. Docs-only correction commit (status updates, approval decisions, `PROMPTS.md`, this audit report, condense `DESIGN.md` to 1–2 pages).
2. Backend wording change per Q-12 (if Option A) or approved enhancement (if Option B).
3. Implement `public/app.js`; make the browser UI functional.
4. Fix the stale test counts and add persistence/UI-support checks; run full `node --test`.
5. Browser smoke tests for all four roles, all five views, preemption preview, notifications, mobile layout; check `localhost:8080`.
6. Write `README.md`; update `DECISIONS.md` final summary and checklist statuses; small commits at each step.
7. Hand off for candidate-authored final reflection and public-repository push (repository is required to be PUBLIC; push only after separate explicit approval).

---

## 6. Files changed in this audit pass

| File | Change |
|---|---|
| `PROMPTS.md` | Prompt 003 appended verbatim (uncommitted; Git identity per Q-10 not invented) |
| `AUDIT_REPORT.md` | Created (this report) |
| All application code, tests, HTML/CSS and original PDF | **Unchanged** |

---

## 7. Resolution after Q-12 / Q-14 (Prompt 004)

| Audit ID | Resolution |
|---|---|
| AUD-01 | **Resolved** — `public/app.js` implemented; browser exercised at `http://localhost:8080` as all four roles (see `DECISIONS.md` top summary). Static API test now passes. |
| AUD-02 | **Resolved** — `README.md` written with exact setup, run, reset, walkthrough, API and tests. |
| AUD-03 | **Resolved per Q-12 Option A** — preemption notification wording no longer promises re-reservation; UI states the limitation; receiving PR-1001 leaves PM-M09 `AT_RISK`; regression test added. No re-reservation feature implemented. |
| AUD-04 | **Resolved** — stale test counts corrected to 4/3/3; `node --test` → 21 passed, 0 failed. |
| AUD-05 | **Resolved** — `DESIGN.md` rewritten concisely to the brief's 1–2 page target. |
| AUD-06 | **Resolved** — docs updated to approved/post-correction status, approvals recorded, inferred values explicit. |
| AUD-07 | **Resolved in progress** — local Git identity set from the remote commit author (not a placeholder; old commits untouched); remote added/verified read-only; commits made in small increments; unrelated remote history safely reconciled by merge commit `6c736c8` preserving `90f314b`, the remote README heading and all local files. **Public visibility is correct:** repository is required to be PUBLIC (candidate correction, Prompts 005/006). No push yet; normal push awaits separate explicit approval. |
| AUD-08 | **Resolved as far as time permitted** — browser smoke checks actually performed for login of all four roles, Arun preemption modal/flow, Priya notification + PM risk + reliability, Manager approve, Mohan receive. Not claimed: exhaustive cross-browser/mobile, report-breakdown modal, notification-read clicks, low-stock race via UI. |
| AUD-09 | **Resolved** — Prompts 003 and 004 appended verbatim. |
| AUD-10 | **Partly resolved** — persistence verified by temp-DB audit; not added as an automated test due to time-box priority; logout/me pass within the static API test now. |
