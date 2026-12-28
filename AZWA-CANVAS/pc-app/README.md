# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.7.0: AI Team Command Center

The previous Chat Gabungan list has been replaced by Ruang Komando.

### Default roles

1. Bos — final quality control and final revision.
2. Wakil Bos — quality control.
3. Manager — organizes and consolidates team work.
4. SPV — supervises execution and final handoff.
5. Team Leader — creates direction and task breakdown.
6. Copywriter — researches material and writes copy/scripts.
7. Desainer Grafis — reviews copy and prepares visual concepts.
8. Video Editor 1 — video generation/editing plan.
9. Video Editor 2 — alternate editing and continuity review.
10. Video Editor 3 — final video review.

Roles are editable in Accounts. Account display names stay separate.

### Explicit participant selection

- The planner detects explicit account numbers, configured account names, or role names in the user's brief.
- Only explicitly matched accounts are selected. Unmentioned accounts are left out of the job.
- Each selected participant can be unchecked before planning is approved.
- A deterministic dependency order is used: Team Leader -> Copywriter -> Graphic Designer -> Video Editors -> SPV -> Manager -> Wakil Bos -> Bos. This only reorders agents that the user explicitly selected.
- Each participant receives a tailored instruction plus the original brief.
- Results from completed earlier agents are passed to the next selected agent as handoff context.
- Preview verifies that each selected Muse account has a usable session, a recognized conversation, a clear composer, no unsent draft/attachments, and no unresolved approval prompt.
- Starting work requires explicit approval in the UI. No messages are sent during plan generation or preview.
- Tasks run sequentially. If sending or response verification is uncertain, the job stops and does not automatically resend or continue to the next agent.
- A Stop control prevents later stages from starting.
- Agent responses are displayed in one local team timeline. Responses are kept in renderer memory for the current app session and are not written to the AZWA activity log.

### Muse session and sending bridge

The PC app bundles the upstream Ruang Muse v1.3.1 `muse.js` bridge with its origin guard and randomized slot/probe/proof/nonce handshake. The Electron main process uses that bridge only on top-level `https://muse.ai` / `https://www.muse.ai` pages. It checks the active account/thread/composer and refuses to send if a draft, attachment, ambiguous composer, or pending approval is detected. The send flow verifies that the user message appears before waiting for a response.

This is still an initial desktop port and must be validated against current Muse UI behavior on the user's PC before relying on it for real work. A Muse UI change can cause a safe failure. An uncertain send is not retried automatically.

## v0.6.0: quota dashboard

- Per-account quota cards show weekly usage, reset date, Additional tokens, and last retrieved time.
- Manual and 5-minute automatic checks are available.
- The hidden checker uses each account's existing persistent session and reads the visible Settings > General > Usage screen; no private API or cookies are accessed.

## v0.5: immersive workspace

- Muse fills the content area while the account sidebar remains visible for switching.

## Account sessions and app updates

Each account uses an isolated Electron persistent session partition. Updating the portable EXE without deleting app data should preserve the sessions, provided the application identity, app data directory, account IDs, and partition names remain unchanged. Muse can still expire sessions or request reauthentication.

## Privacy and safety

- AZWA does not ask for Muse passwords in its own forms.
- Account sessions remain separate.
- The AI Team bridge runs only on Muse's own origin and uses the reviewed upstream bridge protocol.
- No AZWA cloud backend receives prompts or responses.
- Job content and responses are not written to persistent activity logs by default.
- Do not run the app if workplace IT policy prohibits portable applications.

## Validation checklist

1. Add/configure accounts and set roles in Accounts.
2. Open each selected account once and sign in directly in Muse if needed.
3. Type a brief that names only the intended accounts.
4. Verify the participant list and dependency order; remove any unwanted participant.
5. Click Periksa akun & tujuan and confirm each selected account's destination.
6. Explicitly approve and start the job.
7. Confirm each selected account sends one task, returns one response, and passes its output to the next selected role.
8. Verify accounts not selected remain idle.
9. Test stop, uncertain-send, and login-required handling.

Token/proxy/job metrics, Media Downloader, Broadcast UI, Skill transfer, and backup are separate features and are not part of the current AI Team release.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve the GPL-3.0 license and upstream attribution. Third-party components retain their respective licenses.
