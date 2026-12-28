# AZWA CANVAS

Personal AI workspace based on the GPL-3.0-licensed Ruang Muse project.

## Product direction

- **PC kantor is the primary device** because the main usage window is during office hours (08:00–21:00). It must work in Chrome without installing desktop software.
- Android is the companion device for quick access outside office hours and will be developed after the PC workflow is stable.
- Hybrid desktop dashboard is the main interface, with ten named account workspaces.
- Each Muse account must have an independent authentication session. Ten ordinary tabs in one Chrome profile are **not** considered isolated sessions.
- PC account access will use separate Chrome profiles created through Chrome's own UI, if the company policy permits it. The dashboard will not read, copy, or export Chrome cookies.
- Android will use supported Android WebView profile isolation, subject to device/WebView capability checks.
- No cloud service stores Muse passwords, cookies, or authentication tokens.
- Token usage must come from a real, supported Muse data source; never fabricate estimates.
- Media downloads must use supported, user-authorized download flows.

## Privacy defaults

- Local-first: credentials and sessions remain in the browser/WebView profile managed by the platform.
- AZWA CANVAS must never ask users to type Muse passwords into its own forms.
- No third-party backend for credentials, cookies, session tokens, or private chat contents.
- Backup files containing sensitive data must be encrypted, user-initiated, and accompanied by a clear warning that losing the password makes recovery impossible.
- Activity logs should avoid storing message contents by default.

## Upstream and license

- Upstream: https://github.com/yonschpnks/ruang-muse
- Upstream version: v1.3.1
- License: GNU GPL version 3.0 (GPL-3.0)
- This project must preserve upstream copyright notices and provide the corresponding source code when distributing covered derivative binaries.
- Third-party assets retain their individual licenses.

## Usage priority

1. PC office: primary daily workspace, browser-only, no administrator installation.
2. Android phone: companion for quick checks and mobile use.
3. Home PC: optional secondary development/use device.

All use of a company-managed PC must comply with workplace IT and data policies. If Chrome profile creation or personal Muse access is blocked, do not bypass those controls; use the Android companion for authenticated account sessions while keeping the PC dashboard non-authenticating.

## Current milestone

- PC preview has been opened successfully by the user from a local HTML file in Chrome.
- The preview is UI-only; Muse login, independent sessions, token usage, and download integration are not enabled.
- Development branch: `azwa-canvas/development`.
