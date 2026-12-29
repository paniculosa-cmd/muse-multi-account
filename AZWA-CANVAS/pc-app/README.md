# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.8.0: Chat grup — all logged-in Muse accounts reply

The old role-planner screen is replaced by one persistent group discussion space.

### User experience

- The page is named **Chat grup** by default; the pencil button renames it. The title is stored locally in AZWA settings.
- One composer stays at the bottom of the window.
- Press **Enter** to send. Press **Shift+Enter** to add a new line.
- A user message is sent unchanged to every configured Muse account whose own persistent session is signed in and whose current chat composer/thread passes preflight.
- Every ready account answers independently. Responses appear under that account's display name in the same group timeline.
- Logged-out or unready accounts are skipped and shown with the reason. AZWA does not silently send to an account with a missing login, uncertain destination, unsubmitted draft/attachment, unresolved approval, or ambiguous composer.
- Account display names manually set in Accounts have priority (for example Panic and Kero). New accounts can be added with an empty name to enable automatic naming. AZWA attempts to read an email visible in the signed-in Muse page's profile/navigation area and formats its local part as a display name (e.g. `andika-pratama@gmail.com` -> `Andika Pratama`). If Muse does not expose the email in visible UI, the configured fallback label remains and can be renamed manually.
- Group messages and replies are stored locally in the app window's local storage. They are not uploaded to an AZWA server.

### Sending and response safety

- Each configured account is checked using its own persistent Electron session partition.
- The reviewed upstream Ruang Muse v1.3.1 bridge is used only on top-level `https://muse.ai` / `https://www.muse.ai` pages, with its randomized slot/probe/proof/nonce handshake.
- The exact same text is sent separately to each ready account. Each send is checked for an explicit Muse delivery confirmation.
- Replies are collected only after the exact submitted user message appears in the corresponding account conversation and the answer becomes stable.
- If delivery becomes uncertain, the account's reply is interrupted, or the UI changes, AZWA shows the failure and does not retry automatically.
- Account sessions and message histories in Muse remain separate. AZWA only presents the outgoing question and account replies together in the local group view.

## Account roles and names

- The ten optional role labels remain available in Accounts for organizing the accounts, but group chat does not select only named roles: every logged-in account that passes preflight receives the same question.
- Manually named accounts keep their custom names.
- New accounts added with an empty name use the auto-name mode and attempt to derive a friendly display name from the visible Muse email.
- Changing the account name in Accounts switches it to manual-name mode.

## v0.6.0: quota dashboard

- Per-account quota cards show weekly usage, reset date, Additional tokens, and last retrieved time.
- Manual and 5-minute automatic checks are available.
- The hidden checker uses each account's existing persistent session and reads the visible Settings > General > Usage screen; no private API or cookies are accessed.

## Full workspace and account switching

- Muse fills the content area while the account sidebar remains visible for switching.
- Each account uses its own persistent Electron session partition.
- Panic and Kero retain the legacy partitions from earlier desktop builds.

## App updates without Muse re-login

Updating the portable EXE without deleting app data should preserve the sessions, provided the application identity, app data directory, account IDs, and partition names remain unchanged. Muse can still expire sessions or request reauthentication.

## Privacy and safety

- AZWA does not ask for Muse passwords in its own forms.
- Account sessions remain separate.
- The AI bridge is used only on Muse's own origin.
- No AZWA cloud backend receives prompts or responses.
- The local group chat history is stored only on the device.
- Do not run the app if workplace IT policy prohibits portable applications.

## Validation checklist

1. Build v0.8.0 and open it over the previous version without deleting AppData.
2. Confirm Panic and Kero remain logged in.
3. Rename the group with the pencil button and restart the app to verify the title persists.
4. Type a short prompt and press Enter. Verify both logged-in accounts receive the exact same prompt and reply under their own name.
5. Verify Shift+Enter inserts a new line without sending.
6. Add another account without a display name, sign in, and check whether Muse exposes its email for auto-name display.
7. Sign out one account and verify it is skipped while other logged-in accounts still answer.
8. Verify that a draft/attachment or an uncertain send is not overwritten or automatically resent.

Media Downloader, Broadcast, Skill transfer, backup, and additional proxy/job metrics are separate features and are not enabled by this Chat grup update.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve the GPL-3.0 license and upstream attribution. Third-party components retain their respective licenses.
