# AZWA CANVAS PC Desktop

Local-first Windows portable workspace derived from Ruang Muse v1.3.1 under GPL-3.0.

## v0.12.0 — Group replies in AZWA and separate New Chat rooms

The v0.11.0 live test confirmed that Muse received the question and each account answered in its own workspace, but AZWA did not show those replies in the group timeline. This version changes the reply matcher and adds independent group rooms.

### Group reply collection

- Read Muse's actual message rows in document order using [data-message-item], [data-message-id], and the message role on the row or a nested role marker.
- Find the newly submitted user prompt by exact visible message-body text and current-turn baseline.
- Collect every assistant message row after that user row, up to the next user row. Do not require each assistant bubble to be a newly created DOM node; Muse can recycle/reuse message elements when rendering a turn.
- Read visible .prose contents from each assistant bubble and join them into one reply for that account.
- Keep a diagnostic snapshot (row count, roles, matched prompt length, reply-bubble count and character lengths) when no response can be associated.
- The Muse conversation remains the source of truth. AZWA only mirrors its visible answer into its local group timeline; it does not delete, move, or replace the Muse conversation history.

### Multiple group rooms / New Chat

- The Chat grup header now contains horizontally scrollable room tabs and a **＋ New Chat** button.
- Each group room has its own title, rename action, local AZWA message timeline and ID.
- Each room stores a separate mapping from account ID to that account's Muse conversation URL.
- Before creating a new room, AZWA snapshots the current visible Muse URLs into the currently active room, so existing account conversations remain mapped to the older room.
- New Chat creates a fresh Muse conversation separately for each configured account by finding a unique, visible Muse New Chat control and clicking it through Electron native input.
- AZWA verifies that the Muse URL or conversation identity changed before saving the new per-account thread mapping. If the control is missing or ambiguous, that account is skipped with diagnostic details rather than clicking a guessed control.
- Account provisioning is sequential because the app has one visible native WebContentsView surface. This prevents clicks from being delivered to the wrong account.
- Switching group rooms restores the saved Muse URL for every already-open account view. Opening an account also restores its URL for the active room.
- Group messages are persisted in local storage under a distinct key per room. Existing v0.11.0 global group history is migrated to the original group-main room.
- The same account may participate in many rooms. Every room has its own Muse thread per account; the original Muse conversations remain in the Muse chat history.

### Account behavior

- Every configured account up to the 10-account limit is supported; account IDs are not hard-coded to Panic/Kero.
- Manually named accounts retain their configured names; new auto-name accounts continue to use a visible profile email when Muse exposes one.
- If an account is logged out, New Chat cannot be created for that account. It is reported as skipped and can be provisioned when the account is signed in and the group is used again.

### Muse compatibility references

- musectl OKF-007, live desktop/headless observation dated 2026-12-13: initial history hydration, optimistic user-row IDs, aria-busy, Stop and typing markers.
  https://ffroliva.github.io/musectl/okf/007-chat-turn-markers/
- am94an/muse-mcp documents live Muse selectors including textarea[placeholder="Message"], button[aria-label="Send"], [data-message-item="true"], assistant rows and .prose.
  https://github.com/am94an/muse-mcp/blob/main/muse-browser.js
- Muse's New Chat control is discovered from the currently visible UI. AZWA does not assume a selector or click if the target is ambiguous.

### Regression tests

Playwright tests cover:
- The current Muse composer and page-level Send button.
- History hydration and composer remount.
- Trusted native Send clicks.
- Disabled or missing Send controls.
- Repeated identical prompts.
- Assistant bubbles that are reused/reordered by Muse after a new user turn.
- One unambiguous New Chat control changing the chat identity.
- Multiple/ambiguous New Chat controls being rejected without clicking.

The Windows GitHub Actions workflow runs syntax checks and npm run test:muse before packaging the portable EXE.

### Validation boundary

Browser fixtures validate the bridge logic against the tested Muse DOM patterns. A live end-to-end test with the user's signed-in Muse accounts is still required to confirm that the actual New Chat control is recognized on their current Muse UI and that replies appear in the AZWA timeline. If Muse does not expose a unique New Chat control, AZWA reports the visible controls and does not guess.

## v0.11.0 — Muse hydration, trusted send and turn verification

- Wait for initial Muse history hydration before minting a one-time ticket.
- Tolerate composer remounts only when the logical account/thread context and message baseline remain unchanged.
- Use Electron native mouse input for the trusted Send click.
- Verify the new user row and ignore rows still marked busy.
- Read actual .prose contents and wait for stable assistant output.

## v0.10.0 — Send-button and multi-bubble response fix

- Added global lookup for Muse's button[aria-label="Send"], which may be outside the composer's nearby subtree.
- Waits up to 60 seconds for a disabled Send button.
- Added regression coverage for global Send, disabled/missing Send and repeated prompts.

## v0.9.0 — Muse group chat compatibility and layout fix

- Recognizes textareas, text inputs, contenteditable editors, accessible textboxes and supported open Shadow DOM.
- Adds diagnostics for visible inputs and Send buttons.
- Hides the redundant workspace breadcrumb and local-group label while Chat grup is open.

## v0.8.0 — Chat grup

One shared discussion room replaces the role-based planner. Enter sends; Shift+Enter inserts a newline; the title can be renamed; replies are labelled by account display name; local chat history persists on the device.

All configured signed-in Muse accounts receive the same question. Manually named accounts (Panic, Kero) keep their names; new accounts may use an auto-name derived only from email visibly exposed in Muse's profile/navigation area.

## Accounts, sessions and updates

- Maximum 10 configured accounts, with one isolated Electron persistent partition per account.
- Panic and Kero retain the legacy partitions used by earlier desktop builds.
- Updating the portable EXE without deleting AppData should preserve sessions, provided the application identity, data directory, account IDs and partition names remain unchanged. Muse may still expire sessions or request reauthentication.

## Privacy and workplace use

- AZWA does not ask for Muse passwords in its own forms.
- It does not read or transfer cookies, passwords, bearer tokens or authentication secrets.
- Auto-name mode reads only email text visibly exposed in Muse's profile/navigation UI.
- Group history and room mappings are stored locally.
- Do not run portable applications if workplace IT policy prohibits them.

## Validation checklist

1. Build v0.12.0; GitHub Actions must pass syntax and browser regression tests before creating the EXE.
2. Replace the portable EXE without deleting AppData.
3. Confirm Panic and Kero remain logged in.
4. Open the original Chat grup and send a short question; confirm each answer appears in the same AZWA timeline and remains in the respective Muse chat history.
5. Click New Chat and confirm each account gets a new Muse conversation without deleting the older one.
6. Switch between the original room and the new room; verify each account returns to the mapped Muse thread.
7. Test an account added later, a signed-out account, and an ambiguous/missing Muse New Chat button.
8. Test Enter, Shift+Enter, repeated prompts and multi-bubble answers.

## License and upstream

Upstream app: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Additional Muse UI references: https://github.com/am94an/muse-mcp and https://github.com/ffroliva/musectl. Preserve GPL-3.0 attribution and third-party licenses.
