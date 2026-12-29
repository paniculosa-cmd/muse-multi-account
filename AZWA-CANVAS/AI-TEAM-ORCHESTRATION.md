# AZWA CANVAS — Multi-room Chat Grup

## Desired behavior

The user writes one prompt in an AZWA group room. The same prompt is sent to every configured signed-in Muse account whose corresponding room-specific Muse conversation is ready. Each Muse account replies independently. AZWA mirrors the visible response into one shared local group timeline while the original message and response remain in that account's own Muse history.

## 1. Reply collection by turn boundary

The v0.11.0 live user test proved that Panic and Kero received the prompt and answered inside their own Muse workspaces. AZWA showed zero replies because the response collector relied too heavily on DOM node identity.

v0.12.0:
1. Capture the pre-send visible message-row count and current user-message baseline.
2. After Muse confirms the exact prompt, locate that user row in the current conversation.
3. Normalize message rows through [data-message-item] / [data-message-id], including nested role attributes.
4. Walk the message list after that user row in document order.
5. Collect every assistant row until the next user row.
6. Read each row's visible .prose text and join the bubbles into one account response.
7. Permit Muse to reuse/reorder previously created assistant DOM nodes; do not require every response bubble to have a new node identity.
8. If the answer cannot be collected, retain diagnostics for row roles, counts, prompt match and bubble lengths. Never copy an older turn's answer into the current one.

Public Muse references:
- https://ffroliva.github.io/musectl/okf/007-chat-turn-markers/
- https://github.com/am94an/muse-mcp/blob/main/muse-browser.js

## 2. Independent group rooms / New Chat

Each AZWA room has:
- A unique room ID and editable title.
- Its own local AZWA chat timeline.
- A per-account Muse thread map, keyed by the configured account ID.
- A fresh/persistent marker and creation timestamp.

Creating a room:
1. Snapshot currently open Muse conversation URLs into the active older room before navigation.
2. Create a new AZWA room with fresh=true.
3. For each configured account in sequence, use that account's isolated persistent session.
4. Verify Muse login, idle state, clean composer, no pending approval and initial history completion.
5. Discover one unique, visible New Chat control from the live Muse UI.
6. Click it using Electron native mouse input.
7. Verify that the URL or conversation identity changed and the new history/composer is ready.
8. Save the new Muse URL against the AZWA room and account ID.
9. If signed out, unavailable or ambiguous, skip that account with a reason. Do not guess a button.

The account browser session stores the Muse conversation itself. AZWA stores only the URL mapping and a local mirror of prompt/response messages. It does not clear or rewrite Muse history.

Switching rooms:
1. Save the requested active room ID in AZWA settings.
2. For every account with a saved thread mapping, load that Muse URL into its isolated WebContentsView.
3. An account opened later uses the active room's saved thread URL.
4. A fresh room with missing per-account mappings retries provisioning before the next prompt.
5. A room's group timeline is loaded from its own localStorage key.

The original v0.11.0 global chat-history key is migrated to group-main on first run after upgrade.

## 3. All accounts

- Every configured account up to 10 is included; nothing is hard-coded to Panic/Kero.
- Manually named display names are retained.
- Auto-name mode reads only the email visibly exposed in Muse's profile/navigation area.
- All accounts receive the same prompt when signed in and ready in that room.
- If an account is not logged in or a New Chat cannot be verified, it is skipped; its older Muse histories remain untouched.

## 4. Safety and concurrency

- Only HTTPS muse.ai / www.muse.ai URLs can be saved as thread mappings.
- New Chat targets must be unique and visible; ambiguous controls are rejected.
- New Chat provisioning is sequential because all account WebContentsViews share one visible native input surface.
- Sending, opening an account, hiding workspaces or switching rooms waits for provisioning to complete.
- Uncertain sends are never automatically retried.
- No Muse password, cookie, bearer token or hidden application auth state is read or stored.

## 5. Regression tests

Playwright browser fixtures cover:
- Current Muse composer + global Send button.
- History hydration / composer remount.
- Trusted native click.
- Disabled/missing Send.
- Repeated identical prompts.
- Reused assistant bubble nodes repositioned below the current user prompt.
- A single unambiguous New Chat control changing route/thread identity.
- Multiple New Chat controls rejected without clicking.

GitHub Actions runs syntax checks and npm run test:muse before packaging v0.12.0.

## 6. Live validation boundary

Fixtures validate the bridge behavior against selected Muse patterns. The user must still verify live that:
- Answers from Panic/Kero appear inside the AZWA group room.
- Each account's original Muse transcript still exists.
- New Chat creates a distinct Muse thread for each signed-in account.
- Switching back to older group rooms restores the correct Muse thread.
