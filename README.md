# Muse Multi Account

An Android starter app with ten isolated browser profiles for use with Muse AI.

## Build

The repository includes a GitHub Actions workflow. Push to `main` or run **Actions → Build Muse Multi Account APK → Run workflow**. Download the `Muse-Multi-Account-debug` artifact from the completed run.

## Important notes

- Each account activity runs in a dedicated Android process and sets a distinct WebView data directory suffix. This requires Android 9 (API 28) or newer.
- Sign in through the official Muse website. Some services may restrict embedded WebViews or require their official app/browser.
- This is an unsigned debug APK for testing, not a Play Store release.
- The app does not collect or upload account credentials. Keep your GitHub repository private.
