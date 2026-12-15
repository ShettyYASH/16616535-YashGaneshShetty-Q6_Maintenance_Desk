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

<!-- Append new entries as: ## Prompt NNN — short label (YYYY-MM-DD) ... -->
