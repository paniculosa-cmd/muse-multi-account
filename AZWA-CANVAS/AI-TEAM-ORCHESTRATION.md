# AZWA CANVAS — Chat Grup

## Product behavior

AZWA CANVAS PC v0.8.0 uses a single group discussion room. The user writes one question and every configured Muse account whose session is logged in and whose current conversation passes safety preflight receives the same question and returns an independent answer.

This is a group chat, not a role-based task planner. The ten role labels remain optional account metadata and do not decide who receives a group question.

## User interface

- Page title: Chat grup, editable via a pencil icon.
- A single conversation timeline shows the user's messages and separate replies labelled by account display name.
- A single composer is pinned at the bottom.
- Enter sends; Shift+Enter inserts a newline.
- The title and chat history persist locally.
- No participant selector or task-plan approval step is shown for ordinary group questions.

## Accounts and names

- All configured accounts are checked when the user sends a question.
- An account responds only if its own persisted Muse session is authenticated and its composer/thread can be verified.
- An account with a manual display name uses that name (e.g. Panic or Kero).
- New accounts can be created in auto-name mode by leaving the display-name prompt blank.
- In auto-name mode, the app tries to read an email address exposed in visible Muse profile/navigation UI and converts the email local part into a friendly display name (e.g. andika-pratama@gmail.com -> Andika Pratama).
- If Muse does not expose an email in visible UI, the app keeps the fallback label and lets the user set a manual name.
- Login-required or unready accounts are visibly skipped with the reason. They must not block other ready accounts from answering.

## Dispatch and response pipeline

1. Add the user's exact question as a user bubble in the group timeline.
2. For every configured account, load or reuse its isolated persistent session.
3. Verify the Muse origin, login state, composer, current conversation/thread, empty draft/attachment state, and absence of unresolved approval.
4. Skip accounts that fail preflight and show the reason.
5. Send the identical user question separately to all ready accounts in parallel.
6. Verify each sent user message appears in that account's conversation.
7. Collect only the assistant response associated with that exact submitted prompt, once it becomes stable.
8. Render each response under its account name in the shared group timeline.
9. Do not automatically retry an uncertain delivery. Show the failure and let the user inspect the relevant Muse account.

## Security and privacy

- Every account uses its existing separate Electron partition.
- The upstream Ruang Muse v1.3.1 bridge runs only on the top-level Muse origin and uses its randomized handshake.
- The app does not read or transfer cookies, passwords, bearer tokens, or other authentication secrets.
- Email auto-naming only reads email text that is visibly exposed in Muse's profile/navigation interface; it does not inspect hidden application state.
- The local group chat history stays in local app storage and is not sent to an AZWA cloud service.

## Validation status

Source syntax has been checked locally in this development turn. The end-to-end behavior has not yet been tested against the user's live Muse sessions. Build v0.8.0 and verify with two signed-in accounts, then test one signed-out account, email visibility, manual account names, Shift+Enter, and delivery uncertainty.

A Muse UI change may cause preflight or reply collection to fail safely. Source-level syntax checks are not proof of a successful live send/response cycle.
