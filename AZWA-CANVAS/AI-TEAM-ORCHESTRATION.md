# AZWA CANVAS AI Team — Command Center Specification

## Implementation status — PC v0.7.0 source

The initial desktop implementation is now present in `AZWA-CANVAS/pc-app`:
- The old Chat Gabungan inbox page is replaced by Ruang Komando.
- Account roles are stored separately from editable account display names, with the requested ten default roles.
- The planner detects explicit account number, configured account name, or role mentions, including shorthand number lists such as "akun 8, 9, 10".
- The sample 05 -> 06 -> 07 plan has been checked locally against the requested example.
- Unmentioned accounts are excluded. Accounts not yet configured are reported instead of being silently created.
- The user can remove selected agents before preview.
- Preview checks the Muse session and composer/thread for every selected account. It blocks on missing login, unclear destination, drafts/attachments, and pending approvals.
- Start requires explicit confirmation. Every message uses a distinct persistent account partition and the audited upstream bridge handshake.
- Each account's exact thread is bound to the preview; a changed destination stops the job.
- Jobs are sequential, previous agent responses are handed to the next selected agent, and responses are collected only when they match the dispatched prompt.
- Stop prevents later stages. An already-sent stage is allowed to finish; an uncertain send is not automatically retried.
- Team messages/results are shown in a local, in-memory timeline and are not persisted to the AZWA activity log.

**Validation boundary:** JavaScript syntax and planner behavior have been checked in source. The desktop app has not yet been built and tested live against the user's current Muse sessions. Before using it for consequential work, build v0.7.0 and test one selected account, then the sample 05 -> 06 -> 07 flow. Muse's current DOM selectors may cause a safe preflight/send/result failure; do not treat source completion as runtime proof.

---

## Product correction

The previous "Chat Gabungan" inbox concept is not the desired feature. Replace it with an **AI Team Command Center** (Ruang Komando): the user gives one instruction and selected Muse accounts act as role-based team members. The user is the director/boss.

This is not a merged inbox and not a broadcast-to-all feature.

## Team roles (initial defaults)

| Account | Role | Default responsibility |
|---|---|---|
| 01 | Boss | Final quality control; reviews/revises deputy QC |
| 02 | Deputy Boss | Quality control and quality checks |
| 03 | Manager | Organizes/cleans work and coordinates |
| 04 | Supervisor (SPV) | Supervises and executes final handoff |
| 05 | Team Leader | Gives direction, task breakdown, light revision |
| 06 | Copywriter | Researches source material and writes copy/scripts |
| 07 | Graphic Designer | Plans/checks visuals and creates visual concepts |
| 08 | Video Editor 1 | Generates/edits video |
| 09 | Video Editor 2 | Generates/edits video |
| 10 | Video Editor 3 | Generates/edits video |

Role labels and responsibilities must be editable in Settings. Account display names remain separately editable.

## Core operating rule: only explicitly selected agents work

- Parse explicit references in the user's instruction, such as "akun ke 6", "akun 5", "Team Leader", or an account's configured name.
- Only matched/selected accounts enter that job.
- Unmentioned accounts remain idle, even if their hierarchy would normally supervise the work.
- If the request does not identify an account or role clearly, show a participant picker; never silently run all ten accounts.
- Before sending anything to Muse, show an execution preview with selected accounts, roles, individualized task instructions, dependencies, and the exact Muse chat destination for each account.
- Require one explicit user confirmation to dispatch. No automatic approvals or hidden sends.

## Example request

User:
"Gess, buat konten tentang Ramadan ya. Temanya apa yang membatalkan puasa. Akun ke-6 cari materi, akun ke-5 bantu arahin, akun ke-7 tolong cek sekalian."

Expected participants:
- 05 Team Leader
- 06 Copywriter
- 07 Graphic Designer

Accounts 01–04 and 08–10 remain idle.

## Example dependency plan

1. **Direction stage — Account 05 (Team Leader).** Translate the brief into audience, angle, content structure, factual checklist, and guidance for the copywriter/designer.
2. **Research/draft stage — Account 06 (Copywriter).** Research the topic, distinguish well-supported facts from uncertain claims, then provide a sourced content outline and draft. Include the direction from Account 05.
3. **Visual review stage — Account 07 (Graphic Designer).** Review the brief, Account 05 direction, and Account 06 draft. Return a visual concept, scene/slide plan, design notes, and concrete corrections. Do not fabricate religious/legal/health facts.
4. The outputs are displayed in one AZWA team conversation with clear role/account labels. Each account's real Muse session and conversation remain separate.

Ordering is based on role dependencies, not merely the order of account numbers in the original sentence. The user can edit the dependency order before dispatch.

## Command Center UI

Replace the old "Chat Gabungan" page with **Ruang Komando / AI Team**:
- One main composer for the user's instruction.
- Local team conversation/job timeline showing the original brief, plan preview, agent status, and responses.
- Role/account labels on every agent response.
- Participant chips and a clear "only selected agents" indicator.
- Execution preview and confirmation before dispatch.
- Per-agent states: waiting, preparing, sent, working, completed, needs review, failed, uncertain.
- Controls to stop future stages, retry a failed agent, revise its task, and pass approved output to the next selected agent.
- Keep completed outputs visible in the same AZWA job thread without mixing Muse cookies or account sessions.

## Session, delivery, and response rules

- Each agent uses its own existing persistent Muse session partition.
- Never share passwords, cookies, bearer tokens, or private login storage between accounts.
- Before dispatch, verify the Muse origin, active account session, composer, and selected conversation/thread. If any are ambiguous, stop and ask the user to choose the correct destination.
- Use a verified UI-based send sequence with draft/attachment checks and delivery confirmation. Do not use undocumented/private Muse APIs.
- Do not blindly retry a send when the send result is uncertain; show "check conversation" to prevent duplicate prompts.
- Poll each selected account for completion and extract only the response belonging to that dispatched user prompt.
- Pass an agent's output to later selected agents only within the same user-approved job.
- Keep job output and logs local on the device. Do not upload content to an AZWA cloud service.
- Keep messages, prompts, and generated files out of persistent diagnostic logs by default. Store only the task metadata and output needed to display the active job, with explicit local clear/delete controls.

## Implementation milestones

1. Replace unified inbox UI with the Command Center UI and role configuration.
2. Port the audited upstream Ruang Muse v1.3.1 Muse bridge/send verification flow into Electron, keeping its origin guard, random proof/nonce handshake, composer/thread inspection, draft checks, and post-send confirmation.
3. Add the orchestrator: natural-language participant matching, editable per-agent task prompts, dependency scheduling, response collection, and handoff.
4. Test with one account first, then the 05 → 06 → 07 workflow, then larger teams.
5. Only claim "working" after the selected accounts actually send, return responses, and the unrelated accounts remain idle.

## Non-goals

- Do not turn this into a plain inbox that only lists old conversations.
- Do not broadcast the same raw message to all accounts.
- Do not automatically activate every account or every supervisor.
- Do not claim token/proxy/job metrics without a real source.
