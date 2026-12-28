# AZWA CANVAS PC Desktop

Windows portable workspace derived from Ruang Muse under GPL-3.0.

## v0.4 account navigation

- Sidebar lists configured accounts only; it no longer displays ten empty slots.
- First run uses two account labels: Panic and Kero.
- Click an account in the sidebar to switch straight to its embedded Muse workspace.
- Add further profiles up to ten from the sidebar or Accounts page.
- Each profile uses a stable, distinct persistent Electron session partition.
- Dashboard shows elapsed workspace duration since the account was first opened during the current app run.
- Dashboard includes a per-account token comparison panel. Token values remain unavailable until a real supported Muse data source has been verified; usage bars are deliberately unfilled instead of showing estimates.
- The app separates "workspace opened" from "login verified". A loaded Muse page is not proof of authentication.

## Privacy and security

- Muse opens directly at https://muse.ai/ inside AZWA CANVAS.
- AZWA does not ask for Muse passwords in its own forms and does not copy cookies or auth tokens to settings.
- Account names and theme are saved locally in the current Windows user's application data folder.
- Each account has its own persistent session partition.
- Renderer uses context isolation and sandboxing; embedded Muse views do not receive the AZWA preload bridge.
- No AZWA cloud backend receives private account data.
- Run the portable executable only if permitted by workplace IT policy.

## Test checklist

1. Open Panic and sign in directly on the Muse page inside AZWA.
2. Click Kero in the always-visible sidebar and sign in separately.
3. Switch back to Panic and confirm its Muse session is distinct.
4. Check that the workspace timer remains visible when switching between accounts.
5. Restart AZWA and confirm that each account's independent persistent session remains available.

Token usage, verified login detection, Media Downloader, Broadcast, Approval, Skill transfer, and backup are not enabled in this PC build.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve upstream copyright and GPL-3.0 notices. Third-party components retain their respective licenses.
