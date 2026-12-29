# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.13.0 — Reliable reply mirroring and room management

The v0.12.1 live user run confirmed that Panic and Kero receive the prompt and answer in their own Muse workspace. AZWA still reported that it could not verify the user bubble, so it stopped before copying their answers into the shared group room.

### Reply mirroring fix

- Capture the visible assistant-message baseline before sending a prompt.
- Keep the exact user-row turn matcher as the primary path.
- Add a fallback: if Muse's user-row role marker is not discoverable but one or more assistant bubbles are new or have changed since the pre-send baseline in the same account/thread, mark the turn accepted.
- Collect all assistant bubbles that are new or changed since the pre-send baseline. This supports Muse reusing a DOM node or final message ID for a response.
- Continue to enforce account/thread context; do not copy replies from a different conversation.
- Keep diagnostics indicating whether the user-row marker or assistant-reply fallback was used.
- AZWA mirrors the visible text into its local group room. The source conversation and transcript remain in that account's Muse history.

### Room archive and deletion

- Active rooms appear in the normal room list.
- The Archive toggle displays archived rooms.
- Every room can be archived, restored or deleted.
- Archiving hides a room from the active list but retains its AZWA transcript and Muse thread mappings.
- Restoring makes the room appear in the active list again.
- Deleting removes only the AZWA room metadata, its local group transcript and mappings. It does not delete the original chats/history inside Muse.
- A confirmation is shown before archiving/deleting.
- The last remaining room cannot be deleted or archived unless another active room exists.
- The main process prevents room changes while a group job or New Chat provisioning is running.

### Regression tests

The Playwright suite covers:
- Current Muse composer + global Send button.
- History hydration / composer remount.
- Trusted native click.
- Disabled/missing Send.
- Repeated identical prompts.
- Reused assistant bubble nodes.
- New Chat unique target and ambiguous-target rejection.
- User-message role marker missing while the assistant replies appear.
- Module-scope room provisioning queue.
- Archive/restore/delete actions and the guarantee that Muse history is not deleted.

GitHub Actions runs syntax checks and the Muse browser fixture tests before packaging the Windows portable EXE.

### Validation boundary

The fallback is specifically intended to handle the observed live failure. Browser fixtures validate the selector and state logic; the new EXE still requires a live test with the user's logged-in Muse accounts to confirm that their current DOM is captured correctly. If it still fails, the group bubble will include a safe diagnostic reason rather than claiming an answer was received.

## Previous versions

- v0.12.1: hotfix for the missing module-scope roomProvisionJobs variable.
- v0.12.0: multiple group rooms and per-account Muse thread mappings.
- v0.11.0: Muse history hydration, trusted native Send and turn verification.
- v0.10.0: global Send lookup and multi-bubble response tests.

## Accounts, sessions and updates

- Maximum 10 configured accounts, each with an isolated Electron persistent session partition.
- Panic and Kero keep the legacy partitions used by earlier desktop builds.
- Updating the portable EXE without deleting AppData should preserve sessions when the app identity, data directory, account IDs and partition names remain unchanged. Muse may still expire sessions or request reauthentication.

## Privacy and workplace use

- AZWA does not ask for Muse passwords in its own forms.
- It does not read or transfer cookies, passwords, bearer tokens or authentication secrets.
- Group room titles, AZWA transcripts and Muse URL mappings are stored locally.
- Deleting an AZWA room does not delete Muse history.
- Do not run portable applications if workplace IT policy prohibits them.

## Validation checklist

1. Build v0.13.0; GitHub Actions must pass syntax and browser tests before creating the EXE.
2. Replace the old portable EXE without deleting AppData.
3. Confirm Panic and Kero remain logged in.
4. Send a short question from Chat grup; verify each answer appears under that account in the group timeline.
5. Confirm the same messages remain in the account's Muse conversation.
6. Create a New Chat and verify that each account uses its own new Muse thread.
7. Archive a room, open the Archive list, restore it, then delete a test room.
8. Confirm deleting an AZWA room leaves the Muse conversation/history intact.

## License and upstream

Upstream app: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Muse DOM references: https://ffroliva.github.io/musectl/okf/007-chat-turn-markers/ and https://github.com/am94an/muse-mcp/blob/main/muse-browser.js. Preserve GPL-3.0 attribution and third-party licenses.
