# PROMPTS — Raw AI Prompt Log

This file records every raw prompt sent to an AI tool during the assessment, in
chronological order, including failed or duplicated attempts. It is a mandatory
submission artifact. Do not edit or "clean up" prompt text; append new prompts
below the last entry.

AI tool used: OpenCode coding agent (DeepSeek V4.1 Flash 1214).

---

## Prompt 001 — Initial task hand-off (2026-12-15)

Submitted in one chat message. The request text and attachment line were pasted
twice in the same message (the second copy is an accidental duplicate, not a
second prompt); the PDF path appeared an additional time. Verbatim message:

```text
this is the task assigned to me guide me through all the steps how and what to do and help me in successfully making the mini project work 
lets build step by step
Attached file: `C:\Users\Hp\Downloads\Q6 Maintenance Desk Candidate Brief.pdf`

this is the task assigned to me guide me through all the steps how and what to do and help me in successfully making the mini project work 
lets build step by step
Attached file: `C:\Users\Hp\Downloads\Q6 Maintenance Desk Candidate Brief.pdf`
Attached file: `C:\Users\Hp\Downloads\Q6 Maintenance Desk Candidate Brief.pdf`
```

No further prompts were sent to any AI tool before the implementation below.

---

## Prompt 002 — Requirement-first review and approval gate (2026-12-15)

Sent after the earlier assistant turn had already produced backend code, tests
and partial frontend files. It pauses all implementation until approval.
Verbatim message:

```text
We are building the AmiT Maintenance Desk project based on the candidate brief PDF: `Q6 Maintenance Desk Candidate Brief.pdf`.

IMPORTANT INSTRUCTIONS:
1. Use ONLY OpenCode to complete this project.
2. Follow every requirement in the candidate brief. Do not skip any task.
3. Do not start coding immediately.
4. First inspect the candidate brief PDF and understand the complete requirements.
5. Inspect all existing files in the project folder before making changes.
6. Do not assume requirements that are not mentioned in the brief. Clearly identify assumptions.
7. Explain your findings and decisions clearly.

YOUR FIRST TASK:

Read the entire candidate brief PDF carefully.

Extract and organize:
- Every functional requirement.
- Every technical requirement.
- All expected features and workflows.
- User roles and permissions.
- Required data models and entities.
- Business rules and validations.
- UI and UX requirements.
- API and backend requirements.
- Testing requirements.
- Documentation and submission requirements.
- Any constraints, deliverables or evaluation criteria.

Create a detailed requirement checklist. Give each requirement a unique ID so we can track completion.

Also identify:
- Recommended project architecture.
- Important implementation steps.
- Potential technical challenges.
- Assumptions that need confirmation.
- Dependencies between tasks.

DOCUMENTATION:
Prepare:
1. `DESIGN.md` – proposed system architecture and design.
2. `ASSUMPTIONS.md` – assumptions and unresolved questions.
3. `PROMPTS.md` – record of prompts used.
4. `DECISIONS.md` – record of important technical decisions.

IMPORTANT:
- Do not implement the application yet.
- Do not skip or simplify any requirement.
- Do not invent features.
- Do not modify or delete the original candidate brief.
- Do not proceed to application coding without my approval.

At the end, show:
1. Complete requirement checklist.
2. Proposed architecture.
3. Project implementation roadmap.
4. Files created or updated.
5. Questions requiring my approval.

STOP and WAIT for my approval before proceeding.
```

---

## Prompt 003 — Phase 1 decisions and audit-before-implementation instruction (2026-12-15)

Verbatim message:

```text
I have reviewed the Phase 1 report.

My decisions:

Q-01: Keep the existing frozen work. Audit the backend, frontend and tests against the complete requirements checklist before modifying anything.
Q-02: Approve the proposed emergency preemption policy, taking the latest-due PM reservation first, with atomic updates and explicit consent.
Q-03: Approve the proposed work-order transition flow.
Q-04: Approve the proposed MTTR and MTBF formulas, but document the assumptions clearly.
Q-05: Approve the proposed duplicate-safe Purchase Requisition workflow.
Q-06: Approve the proposed role permission matrix.
Q-07: Approve the proposed sample data assumptions. Clearly document inferred values.
Q-08: Approve persisted in-app notifications.
Q-09: Approve the proposed PR approval and receipt permissions.
Q-10: Do not invent Git identity or remote details. Wait until I provide my actual GitHub details and verify the remote connection.
Q-11: You may create README.md during the build phase. I will personally write the final reflection in my own words.

IMPORTANT:
Do not start implementation until the existing code audit is complete. Show me any requirement gaps, test failures and necessary corrections first. Preserve the original PDF and maintain PROMPTS.md chronologically with every raw prompt. Follow the 90-minute assessment constraint and commit in small meaningful increments.
```

---

## Prompt 004 — Audit decisions and approval to implement corrections (2026-12-15)

Verbatim message:

```text
Q-12: I approve Option A. Keep AT_RISK PMs flagged after stock replenishment. Do not implement the re-reservation feature. Correct the notification/UI wording and document this limitation.
Q-13:
- GitHub repository: https://github.com/ShettyYASH/16616535-YashGaneshShetty-Q6_Maintenance_Desk
- Use HTTPS with Git Credential Manager for authentication.
- Leave the existing commits 3ed7edd and c0cb9e0 unchanged. Do not rewrite history.
- Do not use the placeholder Git identity for any new commits. Ask me for my actual Git email if it is not available. Do not invent one.
- Verify the remote and repository visibility. Do not force-push or overwrite remote history.
Q-14: APPROVED. Begin corrections and implementation immediately.

TIME CONSTRAINT: Approximately 30 minutes remain. Prioritize in this order:
1. Implement public/app.js so the application works in the browser.
2. Fix the two incorrect API test expectations (4, 3, 3).
3. Run the complete test suite and fix genuine failures.
4. Add the README with exact setup and run instructions.
5. Verify all four roles and core workflows as far as time permits.
6. Update DESIGN.md, DECISIONS.md and REQUIREMENTS_CHECKLIST.md.
7. Commit meaningful increments only after verifying Git identity.

Do not spend time on optional features or redesign. Preserve the existing working backend and its business rules. Do not claim browser verification unless it was actually performed. Do not push until I explicitly approve the final push. Continue working without another approval gate unless a genuinely blocking decision is required.
```

> Git remote verification note (read-only, during Prompt 004): the GitHub API
> reported the repository as **public** (`private=false`, `visibility=public`),
> default branch `main`, with remote commit `90f314b...` already present.
> **Correction (Prompts 005/006):** the candidate clarified that the GitHub
> repository is required to be **PUBLIC** and is correctly public; the earlier
> note treating public visibility as a conflict with a private-repo requirement
> is superseded. No visibility change was made, and no push was performed.

---

## Prompt 005 — Public repository correction; inspect histories and propose reconciliation before push (2026-12-15)

Verbatim message:

```text
Correction: The candidate instructions require the GitHub repository to be PUBLIC. Keep the repository public. Do not change its visibility.

Now inspect the divergent local and remote Git histories. Preserve all existing remote commits and the remote README. Reconcile the histories safely without force-pushing, deleting files or overwriting remote content. Show me the proposed merge/reconciliation plan first. Do not push until I explicitly approve.
```

---

## Prompt 006 — Approval of unrelated-histories merge and local docs corrections; no push yet (2026-12-15)

Verbatim message:

```text
I approve the proposed unrelated-histories merge approach and local documentation corrections.

Proceed with the local merge, preserving:
- Remote commit 90f314b and its README heading.
- All existing local commits without rewriting or amending them.
- The complete local README content.
- All existing project files.

Follow your proposed steps exactly. If any unexpected conflict occurs, abort the merge and report it.

Correct the documentation to state that the GitHub repository is required to be PUBLIC and is correctly public.

After merging:
- Verify both histories are preserved.
- Verify there are no unintended deletions.
- Run node --test and confirm all tests pass.
- Show me the final git status, git log graph and diff summary.

IMPORTANT: Do not push anything to GitHub yet. Stop after local verification and wait for my separate explicit approval to push.
```

---

## Prompt 007 — Explicit approval for final GitHub push (2026-12-15)

Verbatim message:

```text
I explicitly approve the final GitHub push.

Execute only:
git push -u origin main

Use a normal push. Never use force-push or overwrite remote history.

After pushing:
1. Verify the remote main points to commit 990e1da.
2. Verify commit 90f314b is preserved in remote history.
3. Verify the README is present.
4. Verify the repository remains public.
5. Show me the final GitHub repository URL and push result.

If the push is rejected or any unexpected issue occurs, stop and report it. Do not attempt destructive recovery.
```

---

## Prompt 008 — Retry push command (2026-12-15)

Verbatim message:

```text
git push -u origin main
```

---

## Prompt 009 — Run the project (2026-12-15)

Verbatim message:

```text
run the project
```

---

## Prompt 010 — Presentation explanation (2026-12-15)

Verbatim message:

```text
explain in simple word how to present my project
```

---

## Prompt 011 — Create final submission report (2026-12-15)

Verbatim message:

```text
i want to create a new file in my repo

as final_submission report

write this inside it


it was a very exciting and stressfull work 

even though i did not have to code planning and execution in correct way was difficult beacuse of 90 min time constraint

the problems that i faced was 
1.i prompted in wrong way telling the opencode to code my entire project in one go
here,i wasted my time .

then i used chatgpt to just prompt me in a good way and i split my functionality into different parts

i worked on project part by part this helped me

Overall it was a great experience and i learnt many new things.
```

<!-- Append new entries as: ## Prompt NNN — short label (YYYY-MM-DD) ... -->
