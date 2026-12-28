# AZWA CANVAS PC Desktop

Windows portable workspace derived from Ruang Muse under GPL-3.0.

## v0.4 account navigation

- Sidebar lists configured accounts only; it no longer displays ten empty slots.
- First run uses two account labels: Panic and Kero.
- Click an account in the sidebar to switch straight to its embedded Muse workspace.
- Add further profiles up to ten from the sidebar or Accounts page.
- Each profile uses a stable, distinct persistent Electron session partition.
- Existing first and second profile partitions from the prior desktop preview are preserved for upgrade compatibility.
- Dashboard shows elapsed workspace duration since the account was first opened during the current app run.
- Dashboard includes a per-account token usage panel. Press Refresh token after opening Muse Menu > Settings > General > Usage in each account. The app reads only the visible text on that page (remaining token amount, used percentage, and reset information when shown). The last successful Usage reading is cached locally in token-usage.json; only those usage numbers and the timestamp are stored.
- Token bars represent the displayed percentage used. If Muse does not show the value, AZWA leaves it unavailable rather than estimating.
- An account is shown as Usage-read / login last verified only after its Muse Usage screen yields real usage information. The display includes the last-read time; it is not a live login heartbeat. A page finishing load is not proof of authentication.

## Privacy and security

- Muse opens directly at https://muse.ai/ inside AZWA CANVAS.
- AZWA does not ask for Muse passwords in its own forms and does not copy cookies or auth tokens to settings.
- Token reader only inspects visible page text while the active page is on Muse's own origin; it does not call private endpoints or read cookies.
- Account names and theme are saved locally in the current Windows user's application data folder.
- Each account has its own persistent session partition.
- Renderer uses context isolation and sandboxing; embedded Muse views do not receive the AZWA preload bridge.
- No AZWA cloud backend receives private account data.
- Run the portable executable only if permitted by workplace IT policy.

## Test checklist

1. Open Panic and sign in directly on the Muse page inside AZWA.
2. Open Muse Menu > Settings > General > Usage for Panic.
3. Click Kero in the always-visible sidebar and sign in separately; open its Usage screen too.
4. Return to Dashboard and press Refresh token.
5. Confirm the displayed remaining-token values and percentages match the Muse Usage page for each account.
6. Switch between Panic and Kero, confirm sessions remain separate, and check the timers continue while switching.
7. Restart AZWA and confirm each account's persistent session remains available.

Media Downloader, Broadcast, Approval, Skill transfer, automatic login detection independent of Usage, and backup are not enabled in this PC build.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve upstream copyright and GPL-3.0 notices. Third-party components retain their respective licenses.
