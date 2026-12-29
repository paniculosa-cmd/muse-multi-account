# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.11.0 — Muse hydration, trusted send and turn verification

The v0.10.0 live run showed two different failures: Panic's one-time prepare ticket became stale, and Kero's click did not lead to a verifiable user message.

### Findings from public Muse integrations

- musectl OKF-007 (live desktop/headless observation dated 2026-12-13): the composer can appear before chat history loads; [role=log][data-initial-history-motion=complete] is a history-ready marker; user/assistant rows expose message IDs and roles; an optimistic user message ID may change once after acceptance; a user row's aria-busy must clear before treating the prompt as accepted; Muse uses Stop/Stop task and a typing status while generating.
  Source: https://ffroliva.github.io/musectl/okf/007-chat-turn-markers/
- am94an/muse-mcp documents live Muse selectors confirmed on 2026-12-10: textarea[placeholder="Message"], button[aria-label="Send"], [data-message-item="true"], and assistant rows [data-message-item="true"][data-message-role="assistant"]. It waits for the prompt to appear as a new message row before waiting for replies, reads every new assistant bubble in order, and waits for the text to settle.
  Source: https://github.com/am94an/muse-mcp/blob/main/muse-browser.js
- muse-mcp uses browser automation to click the Send locator. AZWA now uses Electron native webContents.sendInputEvent mouse input instead of calling HTMLElement.click() from page JavaScript.

### v0.11.0 changes

- Prefer Muse's current textarea[placeholder="Message"] composer and recognize its pre-hydration input marker.
- Do not mint an inspection ticket until initial history motion is complete, or the page has a stable message list across the initial hydration window.
- Read optional visible profile email before creating the one-time inspection ticket, avoiding an asynchronous gap that could make the ticket stale.
- Permit the pre-hydration textarea or main chat DOM to be remounted only if logical route/account/thread, user-message count and last existing message identity/text remain unchanged.
- Match prompt text using visible .prose content, ignoring author labels, timestamps and controls outside the message body.
- Recognize exact Muse user/assistant rows, wait for aria-busy to clear, and tolerate an optimistic message ID changing to its final ID.
- Return the Send button's viewport coordinates and click through Electron native mouse input. Acknowledgement is handled before checking the pre-send baseline because a successful send clears the composer and inserts a user row.
- Confirm a new matching user row before reporting that the prompt was sent.
- Wait for stop, typing and skeleton markers to clear and for the combined reply text to remain unchanged for six seconds.
- Add regression tests for history hydration, composer remount, trusted native click, optimistic/final message ID changes, disabled/missing Send, repeated prompts and multi-bubble replies.

### Validation boundary

GitHub Actions runs source syntax checks and Playwright browser-fixture regression tests before packaging. Passing fixtures validates those simulated UI cases, not a live send against a signed-in Muse account. The final live test must still show each signed-in account receiving the prompt and returning its own answer. AZWA never automatically resends an uncertain message.

## v0.10.0 — Send-button and multi-bubble response fix

- Added global lookup for Muse's button[aria-label="Send"], which may be outside the composer's nearby subtree.
- Waits up to 60 seconds for a disabled Send button.
- Collects multi-bubble assistant responses and guards against stale identical prompts.
- Added Playwright regression coverage for global Send, disabled/missing Send and repeated prompts.

## v0.9.0 — Muse group chat compatibility and layout fix

- Recognizes textareas, text inputs, contenteditable editors, accessible textboxes and supported open Shadow DOM.
- Adds diagnostics for visible inputs and Send buttons.
- Hides the redundant workspace breadcrumb and local-group label while Chat grup is open.

## v0.8.0 — Chat grup

One shared discussion room replaces the role-based planner. Enter sends; Shift+Enter inserts a newline; the title can be renamed; replies are labelled by account display name; local chat history persists on the device.

Every configured account with its own signed-in, verified Muse chat session receives the same question. Logged-out or unready accounts are skipped. Manually named accounts (Panic, Kero) keep their names; new accounts may use an auto-name derived only from email visibly exposed in Muse's profile/navigation area.

## Accounts, sessions and updates

- Maximum 10 configured accounts, with one isolated Electron persistent partition per account.
- Panic and Kero retain the legacy partitions used by earlier desktop builds.
- Updating the portable EXE without deleting AppData should preserve sessions, provided the application identity, data directory, account IDs and partition names remain unchanged. Muse may still expire sessions or request reauthentication.

## Privacy and workplace use

- AZWA does not ask for Muse passwords in its own forms.
- It does not read or transfer cookies, passwords, bearer tokens or authentication secrets.
- Auto-name mode reads only email text visibly exposed in Muse's profile/navigation UI.
- Group history is stored locally.
- Do not run portable applications if workplace IT policy prohibits them.

## Validation checklist

1. Build v0.11.0; GitHub Actions must pass syntax and browser regression tests before creating the EXE.
2. Replace the portable EXE without deleting AppData.
3. Confirm Panic and Kero remain logged in.
4. Ask a short question in AZWA Chat grup and verify both accounts receive the prompt through native input.
5. Verify the prompt appears as a new user row and replies appear under the correct account names.
6. Test an account added later (up to the 10-account limit), a signed-out account, and an account whose composer is still hydrating.
7. Test Enter, Shift+Enter, repeated prompts and a slow multi-bubble answer.
8. Rename the group and restart AZWA to verify the title persists.

## License and upstream

Upstream app: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Additional Muse UI references: https://github.com/am94an/muse-mcp and https://github.com/ffroliva/musectl. Preserve GPL-3.0 attribution and third-party licenses.
