# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.10.0: Muse send-button and multi-bubble response fix

The v0.9.0 screenshot showed that AZWA could find and fill the chat composer but did not click Send. The failure was in send-button discovery: the old code searched only inside the composer's nearby DOM subtree. Current Muse layouts may render the send action outside that subtree.

### Findings from public GitHub source

- [AI Group Chat — Muse provider](https://github.com/khaivn1996/ai-group-chat/blob/master/src/providers/muse.js) records Muse's logged-in UI selectors surveyed on 2026-11-26: `textarea[aria-label="Message"]`, `button[aria-label="Send"]`, `[data-testid="hatch-composer-stop-button"]`, `[data-testid="hatch-chat-typing-indicator"]`, `[data-message-item][data-message-role="user"]`, `[data-message-item][data-message-role="assistant"]`, and `.prose`.
- [AI Group Chat — shared web provider](https://github.com/khaivn1996/ai-group-chat/blob/master/src/providers/base.js) uses the page-level Send selector, waits for the button to appear and become enabled, then clicks it; Enter is only its fallback.
- [Ruang Muse v1.3.1 bridge tests](https://github.com/yonschpnks/ruang-muse/blob/v1.3.1/tests/muse.cjs) used a different test fixture with a local form and a `Kirim pesan` button. That fixture did not exercise Muse's current `aria-label="Send"` button outside the input's local form. AZWA now has a regression fixture for the current selector layout.

### v0.10.0 changes

- Give `textarea[aria-label="Message"]` a high composer-selection priority.
- Discover `button[aria-label="Send"]` and the Muse hatch send-button test ID across the full visible page, including when the action is outside the textarea's immediate parent/form.
- Keep the send button even when disabled so the bridge can wait for it to become enabled instead of reporting it as missing.
- Distinguish `send-missing` from a visible but disabled button; the desktop layer includes visible Send candidates and disabled state in the error.
- Wait up to 60 seconds for a disabled Muse Send button to become enabled. Uncertain or failed sends are not automatically retried.
- Add Muse-specific stop/typing markers.
- Read all assistant message bubbles after the latest submitted user message using Muse's `data-message-item` / `data-message-role` selectors and `.prose` content. This handles answers split across multiple bubbles.
- Keep a guard against matching an older identical prompt when the same question is sent again.
- Add Playwright browser regression tests for the current Muse DOM structure: Send outside the composer subtree, disabled Send, missing Send, multi-bubble responses, and repeated identical prompts.

### Regression test

The Windows GitHub Actions build installs Playwright Chromium and runs:
```sh
npm run test:muse
```
The portable EXE is built only after the regression tests pass.

**Validation boundary:** source syntax has been checked. The new browser regression tests have been added to GitHub Actions but have not yet been run in this conversation. A live send/response test against the user's signed-in Muse sessions is still required; the independent GitHub selector reference is evidence for the selector shape, not a guarantee Muse will never change it.

## v0.9.0: Muse group chat compatibility and layout fix

- Broaden Muse composer discovery to recognize textareas, text inputs, contenteditable editors, accessible textboxes, and editors inside open Shadow DOM roots.
- Score likely chat composers from visible labels, form context, class and test-id hints; exclude password, email, OTP, search, comment, and feedback fields.
- When DOM message-role attributes are missing, detect the exact newly submitted user message through visible message containers and associate the following assistant response with it.
- Add stable fallback account/thread context based on the isolated Muse session, route and visible conversation heading when Muse omits data-account/data-thread attributes.
- Add a read-only diagnostic report for visible input candidates when preflight cannot recognize the composer.
- Remove the redundant "LOCAL GROUP CHAT" label and hide the workspace breadcrumb while Chat grup is open, moving the title higher.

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

1. Build v0.10.0; GitHub Actions must pass the browser regression tests before it builds the EXE.
2. Replace the portable EXE without deleting AppData.
3. Confirm Panic and Kero remain logged in.
4. Leave each Muse account on the main Chat page.
5. Ask a short question in AZWA Chat grup and verify both accounts receive the exact prompt and reply under the correct name.
6. Test one signed-out account and confirm only that account is skipped.
7. Test Enter and Shift+Enter.
8. Rename the group and restart AZWA to verify the title persists.

## License and upstream

Upstream app: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Additional Muse selector reference: https://github.com/khaivn1996/ai-group-chat. AZWA's bridge changes remain within the upstream GPL-3.0 project. Preserve attribution and third-party licenses.
