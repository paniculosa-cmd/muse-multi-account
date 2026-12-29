# AZWA CANVAS — Multi-room Group Chat

## Live failure being addressed

The v0.12.1 live run showed that Muse received the same prompt in the Panic and Kero workspaces and produced replies in each account, but AZWA failed with "user bubble could not be verified". The send path was successful; the strict user-row marker matcher stopped the answer collector.

## v0.13.0 reply mirroring

1. Capture the account/thread identity and assistant-row snapshot before send.
2. Send using the trusted native Electron input.
3. First try to confirm the prompt using the new user message row, exact prompt text and aria-busy transition.
4. If Muse's user role marker cannot be detected, check for assistant bubbles whose DOM identity is new or whose text changed from the pre-send snapshot in the same account/thread. A changed assistant response is evidence that Muse accepted and processed the prompt.
5. In the team result poll, collect all assistant bubbles following the matched user prompt. If no user marker is found, collect only assistant bubbles that are new/changed since this job's baseline.
6. Wait for Muse's stop/typing/skeleton markers to clear and the combined response to remain stable before returning it.
7. Keep a diagnostic flag showing whether the normal user-row path or assistant-bubble fallback was used.
8. Do not automatically resend uncertain prompts.

Public Muse marker reference: https://ffroliva.github.io/musectl/okf/007-chat-turn-markers/; Muse selectors and multi-bubble reading reference: https://github.com/am94an/muse-mcp/blob/main/muse-browser.js.

## v0.13.0 room management

- Every room has ID/title, archived flag, local AZWA message timeline and per-account Muse thread URL map.
- Active rooms appear in the normal tab list.
- Archive toggle shows archived rooms.
- Archive hides a room from active list but retains metadata, transcript and thread mapping.
- Restore clears archived flag and returns it to active list.
- Delete removes only the AZWA room entry/local transcript/mapping after explicit confirmation. It must not delete Muse chats, navigate to delete them, or clear account session data.
- Do not archive/delete while a group job or New Chat provisioning is active.
- Do not archive the last active room, and do not delete the last remaining room.

## All-account behavior

- Dynamic configured account list, up to 10.
- Every ready signed-in account receives the same prompt in its per-room Muse thread.
- Replies are mirrored into AZWA under the configured display name.
- Original Muse transcript remains in each account's own history.

## Regression tests

Playwright tests cover current selector, global Send, hydration, native click, disabled/missing Send, repeated prompts, reused assistant rows, missing user-role marker fallback, ambiguous New Chat controls, module-scope provisioning queue and static room archive/delete safety checks.

## Live validation remains required

Browser fixtures simulate Muse markup. After installing v0.13.0, verify:
- Panic and Kero responses show inside AZWA Chat grup.
- The same responses remain in their respective Muse histories.
- New Chat creates separate Muse conversations.
- Archive/restore changes only AZWA room visibility.
- Delete removes only AZWA room data and leaves Muse history untouched.
