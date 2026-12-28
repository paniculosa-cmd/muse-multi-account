# PC Session Strategy

## Decision

The office PC is the primary AZWA CANVAS workspace. Use a local-first dashboard in Chrome and platform-managed Chrome profiles only when the workplace policy permits them. Do not implement a server-side browser or a credential proxy. Android is the companion device.

## Why

A normal web page cannot create ten isolated Chrome cookie jars within one Chrome profile. Ten tabs in one profile share the same site session. A dashboard cannot securely manufacture isolation by naming ten cards "accounts".

## PC-first workflow target

1. Create one Chrome profile per Muse account using Chrome's built-in profile UI, only if permitted by workplace policy.
2. Sign in to Muse directly inside the corresponding Chrome profile.
3. Open the AZWA CANVAS dashboard in each profile or use the primary dashboard only for labels and status notes.
4. Never copy cookies, local-storage tokens, passwords, or authorization headers between profiles.
5. If Chrome profile creation is blocked by IT, do not bypass IT controls. Keep the PC dashboard non-authenticating and use the Android app as the account-session host where permitted.

## Android companion workflow target

Use Android WebView's supported profile isolation (for example, AndroidX WebKit profile APIs) only after checking device API level, WebView version, and feature support. Provide a safe fallback when unsupported. Do not claim independent sessions until tested by logging in to two test accounts and confirming cookies/storage do not cross.

## Daily-use priority

The PC experience is optimized for the user's main office usage period (08:00–21:00). It must run in Chrome without local software installation. Android is optimized for quick access away from the PC.

## Data policy

- Store display names and preferences locally in AZWA CANVAS.
- Let the browser/WebView own authentication cookies.
- Do not persist passwords or session cookies in AZWA CANVAS.
- If backup is introduced, encrypt sensitive exports and require explicit user action.
- Do not upload private Muse conversations to any AZWA CANVAS server.

## Unavailable integrations

Token usage, chat metadata, media download, and approval workflows must be implemented only through documented/observed supported Muse behavior, with explicit user confirmation for any action that sends messages or approves operations.
