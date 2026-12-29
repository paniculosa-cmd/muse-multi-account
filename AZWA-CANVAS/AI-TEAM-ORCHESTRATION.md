# AZWA CANVAS — Chat Grup

## Desired behavior

A user asks one question in AZWA. The same text is sent separately to every configured Muse account whose session is signed in and whose current Chat composer can be verified. Each Muse account responds in its own session; AZWA presents replies together in one local group conversation.

## v0.11.0 diagnosis

The v0.10.0 live screenshot exposed two separate failure stages:
- Panic: prepare returned changed. Muse can expose a composer before initial history has loaded, then replace the pre-hydration composer and remount the main chat DOM. A preflight ticket captured before this settles becomes stale.
- Kero: click happened but AZWA could not verify a new user message row. Page-script HTMLElement.click() is not the same as a trusted browser input; prompt matching also needs to read the message body rather than surrounding author labels and controls.

Public Muse references:
- musectl OKF-007, live desktop/headless observation dated 2026-12-13: history hydration marker, optimistic user row ID may change, aria-busy clears when prompt accepted, Stop/Stop task and typing status indicate work.
  https://ffroliva.github.io/musectl/okf/007-chat-turn-markers/
- am94an/muse-mcp, current selector notes: textarea[placeholder="Message"], button[aria-label="Send"], [data-message-item="true"], and assistant [data-message-role="assistant"]. It waits for a new user row before reading responses, collects multiple reply bubbles and requires stable text.
  https://github.com/am94an/muse-mcp/blob/main/muse-browser.js

## v0.11.0 behavior

1. Wait for Muse initial history motion to complete; if there is no explicit marker, require a stable message list across the initial hydration window.
2. Read optional visible profile email before creating the one-time inspection ticket.
3. Capture logical route/account/thread, current user-message count and last existing user-message identity/text.
4. Permit composer/main DOM remount only if the logical chat identity and baseline user-message state remain unchanged.
5. Prefer textarea[placeholder="Message"] and recognize its pre-hydration marker.
6. Find button[aria-label="Send"], scroll into view and return viewport coordinates.
7. Use Electron native mouse input rather than page-script click. Acknowledge the native input before evaluating changes caused by a successful send.
8. Confirm a new user row matching the prompt appears and aria-busy clears. Allow an optimistic Muse message ID to change to its final ID.
9. Match the user's prompt using the visible .prose message body, not the full row text.
10. Read every assistant bubble after the matching user row.
11. Wait for Muse Stop/typing/skeleton indicators to clear and the combined reply text to remain unchanged for six seconds.
12. If send outcome is uncertain, stop and show diagnostics. Never auto-resend.

## All-account behavior

- Every configured account in the settings array is included; account IDs are not hard-coded to Panic/Kero.
- Maximum 10 accounts; each uses a separate persistent session partition.
- Each account has independent preflight. Signed-out, hydrating, draft/attachment, ambiguous or unavailable accounts are skipped with a reason.
- Every ready account receives the exact same question. Each reply appears in the local group timeline under the account's resolved name.

## Regression tests

Playwright browser fixtures cover:
- Current Muse placeholder selector and global Send button outside composer subtree.
- History hydration before inspection ticket creation.
- Pre-hydration composer replaced after history load without invalidating an otherwise unchanged logical chat.
- Trusted native click and browser isTrusted flag.
- User row author metadata outside its .prose body.
- Optimistic message ID changing to final ID after aria-busy clears.
- Disabled/missing Send, repeated identical prompts and multi-bubble assistant responses.

GitHub Actions runs syntax checks and regression tests before packaging.

## UI

- Page title defaults to Chat grup and is renameable.
- One timeline shows user prompts and account-specific replies.
- Composer stays at bottom: Enter sends; Shift+Enter adds a newline.
- Local history persists on device.
