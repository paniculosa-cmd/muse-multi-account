# ZYA — Zone of Your Assistants

Clean-room Android foundation for a multi-account AI workspace.

## Current MVP
- Android app identity: ZYA.
- Ten separate Muse WebView account activities.
- Each account runs in its own Android process and uses a unique WebView data directory suffix (Android 9+).
- Only the INTERNET permission is declared.
- No Accessibility service, SMS, contacts, camera, microphone, background receiver, analytics SDK, ad SDK, auto-approval, cookie export, or remote telemetry.
- JavaScript and DOM storage are enabled only inside the Muse WebView because the Muse website requires browser functionality. File/content access is disabled.
- No credentials are collected by ZYA itself. Login occurs on the Muse website.

## Build
Run `gradle assembleDebug` with JDK 17 and Android SDK installed, or use GitHub Actions workflow `Build ZYA Android APK`.

## Security boundaries
This is a clean-room implementation; it does not copy or embed Muse Switcher source code. The app loads `https://muse.ai/` in isolated WebView profiles. It does not bypass Muse authentication, automate approvals, extract browser cookies, or access other apps' data.

## Not yet implemented
AI Team Chat/provider integrations, token balance, media downloader, archive, encrypted local preferences, and localization. These require explicit provider/API contracts and security review before enabling.
