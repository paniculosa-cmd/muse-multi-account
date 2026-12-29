# AZWA CANVAS — Chat Grup

## Desired behavior

A user asks one question in AZWA. The same text is sent separately to every configured Muse account whose session is signed in and whose current Chat composer can be verified. Each Muse account responds in its own session; AZWA presents the replies together in one local group conversation.

## v0.10.0 Muse UI findings

A separate public GitHub Muse integration documents selectors surveyed 2026-11-26:
- Input: `textarea[aria-label="Message"]`
- Send: `button[aria-label="Send"]`
- Stop/typing: `[data-testid="hatch-composer-stop-button"]`, `[data-testid="hatch-chat-typing-indicator"]`
- User/assistant bubbles: `[data-message-item][data-message-role="user"]`, `[data-message-item][data-message-role="assistant"]`
- Assistant content: `.prose`

Source: https://github.com/khaivn1996/ai-group-chat/blob/master/src/providers/muse.js

The earlier AZWA send lookup only searched within a nearby composer subtree. Muse can expose the Send button outside that subtree, causing a safe "button not ready" result even after the textarea was filled. The new bridge also performs a page-level lookup for the exact Muse Send selector and separately reports a missing versus disabled button.

A response may contain multiple assistant bubbles. AZWA now collects all assistant bubbles between the submitted user message and the next user message, and joins each bubble's visible `.prose` content.

## UI

- Page name defaults to Chat grup.
- Pencil icon renames the group; title persists in local AZWA settings.
- One conversation timeline lists user messages and account-specific replies.
- One composer is pinned at the bottom.
- Enter sends. Shift+Enter inserts a newline.
- Hide the redundant workspace breadcrumb and local-group label while this page is open.
- Keep group history in local storage.

## Account names

- Manually configured names (Panic, Kero, etc.) take priority.
- New account can use automatic naming when added with a blank display name.
- Auto-name reads only email text visible in Muse's profile/navigation UI, then formats the local part (andika-pratama@gmail -> Andika Pratama).
- If the email is not visibly available, retain a fallback label and allow manual rename.

## Send and response pipeline

1. Add the user's question to the local group timeline.
2. Check each configured account's isolated persistent Muse session.
3. Verify the page is signed in and is on the Chat surface.
4. Discover the composer through Muse's current textarea selector, then accessible textboxes/contenteditable fallback, including supported open Shadow DOM content.
5. Find the Send button in the local composer region or through the verified page-level Muse selector; wait for a disabled Send button to become enabled.
6. Verify current chat context, no unsent draft/attachment and no unresolved approval.
7. Send the exact same prompt to each ready account separately.
8. Confirm each user message appeared in that account's chat before collecting the response.
9. Match the assistant response to that exact user message, collect all response bubbles until the next user message, and wait for stable content.
10. Display the response with the account's resolved display name.
11. Skip unready/uncertain accounts and report the reason. Never auto-retry an uncertain send.

## Regression tests and diagnostics

Playwright fixture tests cover:
- Current Muse input selector and a Send button outside the composer's immediate DOM subtree.
- A Send button that is initially disabled, then becomes enabled.
- A missing Send button returning a diagnostic without sending.
- Multi-bubble assistant responses.
- Repeated identical prompts without matching stale messages.

GitHub Actions installs Chromium and runs `npm run test:muse` before building the portable EXE.

A browser fixture passing does not prove live Muse behavior. Build v0.10.0 and verify the same flow on the user's signed-in Muse accounts. If the live DOM differs from the GitHub selector reference, the visible Send button candidates are shown in the account failure message.
