# PC Session Strategy

## Decision

Use a local-first dashboard and platform-managed Chrome profiles. Do not implement a server-side browser or a credential proxy.

## Why

A normal web page cannot create ten isolated Chrome cookie jars within one Chrome profile. Ten tabs in one profile share the same site session. A dashboard cannot securely manufacture isolation by naming ten cards "accounts".

## PC workflow target

1. Create one Chrome profile per Muse account using Chrome's built-in profile UI, only if permitted by workplace policy.
2. Sign in to Muse directly inside the corresponding Chrome profile.
3. Open the AZWA CANVAS dashboard in each profile or use the primary dashboard only for labels and status notes.
4. Never copy cookies, local-storage tokens, passwords, or authorization headers between profiles.
5. If Chrome profile creation is blocked by IT, use the Android app as the account-session host and keep the PC dashboard as a non-authenticating control panel.

## Android workflow target

Use Android WebView's supported profile isolation (for example, AndroidX WebKit profile APIs) only after checking device API level, WebView version, and feature support. Provide a safe fallback when unsupported. Do not claim independent sessions until tested by logging in to two test accounts and confirming cookies/storage do not cross.

## Data policy

- Store display names and preferences locally in AZWA CANVAS.
- Let the browser/WebView own authentication cookies.
- Do not persist passwords or session cookies in AZWA CANVAS.
- If backup is introduced, encrypt sensitive exports and require explicit user action.
- Do not upload private Muse conversations to any AZWA CANVAS server.

## Unavailable integrations

Token usage, chat metadata, media download, and approval workflows must be implemented only through documented/observed supported Muse behavior, with explicit user confirmation for any action that sends messages or approves operations.
