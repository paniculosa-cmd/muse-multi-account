# AZWA CANVAS PC Desktop

A local-first Windows desktop workspace derived from Ruang Muse under GPL-3.0.

## What this build is

This is the first Electron desktop shell for the PC-first AZWA CANVAS workflow. Muse pages are shown inside the AZWA window using Electron WebContentsView, rather than opening a separate Chrome tab.

## Ten isolated account sessions

Each account gets its own persistent Electron session partition:
- persist:azwa-muse-account-01 through persist:azwa-muse-account-10

Electron documents that persistent partitions store sessions separately and pages using the same partition share that session. The app creates one partition per account. Session isolation is an implementation target and still requires manual validation with separate test accounts before relying on it.

## Privacy and security

- Muse is opened directly at https://muse.ai/ inside the selected account's embedded workspace.
- The app never asks for Muse passwords in an AZWA form.
- No Muse cookies, credentials, or tokens are copied into app settings.
- The local renderer has Node integration disabled, context isolation enabled, sandbox enabled, and a restrictive Content Security Policy.
- Embedded Muse views use their own persistent partition, have no preload bridge, and deny optional browser permissions by default.
- Account labels and theme are stored locally in the current Windows user's app data folder.
- No AZWA cloud backend is used.
- This build does not read token usage, chat contents, account identity, or login status.

## Use

1. Download the portable Windows EXE from the GitHub Actions artifact.
2. Run it only if permitted by workplace IT policy.
3. Choose Account 01 and click Buka Muse di AZWA.
4. Sign in directly on the Muse page inside AZWA CANVAS.
5. Switch to Account 02 and sign in separately. Use a distinct test login if you want to verify different account identities.
6. Return to Account 01 and confirm its session remains separate.

The first build may show a Windows SmartScreen / unknown publisher warning because it is not code-signed. Do not bypass any company security control; ask IT to approve the file or checksum first if required.

## Current limitations

- No token meter; only real supported Muse usage data can be shown.
- No downloader yet; download handling must be checked against Muse-supported download behavior.
- No broadcast, approval, skill transfer, or monitor integration yet.
- No session status is marked as verified until manual isolation testing passes.
- OAuth / OTP popups may open in a separate app window but use the same account partition.
- The portable executable is unsigned.

## Build locally (not needed on the office PC)

Requires Node.js 22+ on a development machine.

    npm install
    npm run dist:win

The GitHub Actions workflow builds the Windows portable executable in the cloud.
