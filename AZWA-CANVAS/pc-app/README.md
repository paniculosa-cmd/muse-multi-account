# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.9.0: Muse group chat compatibility and layout fix

- Broaden Muse composer discovery to recognize textareas, text inputs, contenteditable editors, accessible textboxes, and editors inside open Shadow DOM roots.
- Score likely chat composers from visible labels, form context, class and test-id hints; exclude password, email, OTP, search, comment, and feedback fields.
- When DOM message-role attributes are missing, detect the exact newly submitted user message through visible message containers and associate the following assistant response with it.
- Add stable fallback account/thread context based on the isolated Muse session, route and visible conversation heading when Muse omits data-account/data-thread attributes.
- Add a read-only diagnostic report for visible input candidates when preflight cannot recognize the composer.
- Remove the redundant "LOCAL GROUP CHAT" label and hide the workspace breadcrumb while Chat grup is open, moving the title higher.

These are compatibility improvements based on the user's report that v0.8.0 found no composer in either account. They are not yet proof of successful live sends or replies. If Muse changes its current DOM structure again, AZWA will report the visible input candidates and skip sending rather than type into an uncertain field.

## v0.8.0: Chat grup

The former role-based planner is replaced by a single group discussion room.

- The title defaults to Chat grup and can be renamed with the pencil button; the name is stored locally.
- The message composer stays at the bottom.
- Enter sends; Shift+Enter inserts a new line.
- The same user prompt is sent separately to every configured account whose own persistent Muse session is signed in and whose current Chat page and composer pass preflight.
- Each account replies independently. Replies appear in one AZWA timeline, labelled with that account's display name.
- Accounts that are signed out, have a draft/attachment, are waiting on approval, or do not expose a verifiable chat composer/thread are skipped with an explanation.
- Manually named accounts such as Panic and Kero keep their custom names.
- New accounts may be added with a blank display name to enable auto-name mode. AZWA tries to read an email visibly shown in Muse's profile/navigation area and formats the local part as a friendly display name (e.g. `andika-pratama@gmail.com` -> `Andika Pratama`). If Muse does not show an email in the visible page, the configured fallback label remains and can be edited manually.
- Group messages and responses are kept locally in app storage; no AZWA cloud server receives them.

## Sending and response safety

- Each configured account uses its own persistent Electron session partition.
- Panic and Kero continue using the legacy partitions from earlier builds.
- The reviewed upstream Ruang Muse v1.3.1 bridge is only used on top-level `https://muse.ai` / `https://www.muse.ai` pages with a randomized slot/probe/proof/nonce handshake.
- Before sending, AZWA verifies the authenticated page, chat composer, current context, unsent draft/attachments, and pending approval cards.
- The exact same text is sent separately to every account that passes preflight.
- Delivery is confirmed in each account conversation before AZWA waits for a response.
- Responses are accepted only when the exact just-submitted user prompt is found and the assistant answer becomes stable.
- Uncertain sends are never automatically retried. Failed or unready accounts are shown in the group chat.

## Full workspace and account switching

- Muse fills the content area while the account sidebar remains visible for switching.
- Each account has an isolated session partition.
- Updating the portable EXE without deleting AppData should preserve sessions, provided the application identity, data directory, account IDs and partition names remain unchanged. Muse may still expire sessions or request reauthentication.

## Privacy and workplace use

- AZWA does not ask for Muse passwords in its own forms.
- It does not read or transfer cookies, passwords, bearer tokens or authentication secrets.
- Auto-name mode reads only email text visibly exposed in the Muse profile/navigation UI.
- Group history is stored locally.
- Do not run portable applications if workplace IT policy prohibits them.

## Validation checklist

1. Build v0.9.0 and replace the portable EXE without deleting AppData.
2. Confirm Panic and Kero remain logged in.
3. Open each Muse account and leave it on the main Chat page.
4. Ask a short test question in AZWA Chat grup and verify both accounts receive the exact prompt.
5. Verify each response appears under the right account name.
6. Test one signed-out account and confirm only that account is skipped.
7. Test Enter and Shift+Enter.
8. Rename the group and restart AZWA to verify the title persists.

**Validation boundary:** JavaScript syntax and source-level planner/name logic are checked. A successful live Muse send/response cycle has not yet been proven. A Muse UI change may trigger a safe preflight or response-detection failure.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve the GPL-3.0 license and upstream attribution. Third-party components retain their respective licenses.
