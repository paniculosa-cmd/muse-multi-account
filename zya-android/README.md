# ZYA — Zone of Your Assistants

Clean-room Android project; no Muse Switcher source or JS bridge is copied.

## Implemented
- Ten independent Muse WebView sessions in separate Android processes and WebView data directories.
- AI Team Chat: all selected roles reply in one shared transcript. Roles: Boss, Deputy Boss, Manager, SPV, Team Leader, Copywriter, Designer, Video Editor.
- User-configured OpenAI-compatible HTTPS chat-completions provider. API key is memory-only and not archived. Provider API billing/key required; ChatGPT Go subscription does not include API credits automatically.
- Local chat archive, open, delete, and new chat.
- Manual local token/usage ledger. Live Muse balance intentionally not fabricated: no verified supported API contract is configured.
- HTTPS-only WebView navigation, mixed content blocked, Safe Browsing, file/content access disabled.
- Download listener allows only HTTPS URLs on Muse hostnames; it does not export WebView cookies.
- Minimal permissions: INTERNET and ACCESS_NETWORK_STATE only. No accessibility service, SMS, contacts, camera, microphone, ads, analytics, cookie extraction, or remote code loading.

## Build
JDK 17, Android SDK 35, Build Tools and Gradle 8.9: `gradle assembleDebug`.
GitHub Actions workflow: `.github/workflows/zya-android.yml`.

## Limits
The downloader supports regular HTTPS downloads on the allowlisted Muse domains, not blob URLs or cross-domain signed media. AI provider must implement the OpenAI Chat Completions schema. Source requires CI compilation, device testing, and security review before production use.