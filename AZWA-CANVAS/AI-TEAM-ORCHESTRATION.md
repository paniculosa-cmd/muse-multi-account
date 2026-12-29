# AZWA CANVAS — Chat Grup

## Desired behavior

A user asks one question in AZWA. The same text is sent separately to every configured Muse account whose session is signed in and whose current Chat composer can be verified. Each Muse account responds in its own session; AZWA presents the replies together in one local group conversation.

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
4. Discover the composer through visible textarea, text input, contenteditable editor, accessible textbox or supported Shadow DOM content.
5. Exclude login, OTP, password, search, comment and feedback controls.
6. Verify current chat context, no unsent draft/attachment and no unresolved approval.
7. Send the exact same prompt to each ready account separately.
8. Confirm each user message appeared in that account's chat before collecting the response.
9. Match the assistant response to that exact user message, using explicit role markers when present and visible message-container fallback where not.
10. Display the response with the account's resolved display name.
11. Skip unready/uncertain accounts and report the reason. Never auto-retry an uncertain send.

## Validation and diagnostics

A read-only diagnostic operation reports visible text-entry candidates when the composer is not recognized. It does not expose message drafts or credentials. This assists compatibility troubleshooting if Muse adjusts its web UI.

Source syntax checks have passed in development. Live end-to-end Muse sending and reply collection still require verification with the user's real signed-in sessions.
