# AZWA CANVAS

Personal AI workspace based on the GPL-3.0-licensed Ruang Muse project.

## Development direction

- Android is the primary device.
- PC is accessed through Chrome without installing software.
- Hybrid desktop dashboard with separate workspaces.
- Ten independent Muse account profiles are a target; session isolation must be verified on each platform before enabling real login.
- No cloud service stores Muse passwords, cookies, or authentication tokens.
- Token usage must come from an actual Muse-supported data source; never fabricate estimates.
- Media downloads must use supported, user-authorized download flows.

## Upstream

- Project: https://github.com/yonschpnks/ruang-muse
- Upstream release: v1.3.1
- License: GNU GPL v3.0
- Upstream source is the basis for this derivative work. Preserve all required copyright and license notices.
- Third-party assets retain their own licenses.

## Privacy and security principles

- Credentials remain in platform-managed local storage/session profiles.
- Never collect Muse passwords in AZWA CANVAS forms.
- Do not send session cookies or authentication tokens to a third-party backend.
- Backup exports must be encrypted and require an explicit user action.
- Do not claim account isolation until independent-session tests pass.

## Current milestone

Repository bootstrap and architecture notes. No Muse login integration is active yet.
