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
- Dashboard includes a per-account token usage panel. Press Refresh token after opening Muse Menu > Settings > General > Usage in each account. The app reads only the visible text on that page (remaining token amount, used percentage, and reset information when shown). The last successful Usage reading is cached locally.
- Token bars represent the displayed percentage used. If Muse does not show the value, AZWA leaves it unavailable rather than estimating.
- An account is shown as Usage-read / login last verified only after its Muse Usage screen yields real usage information.

## App updates without signing in to Muse again

The PC build is distributed as a Windows portable EXE to avoid an installation step on a managed office computer. With this target, the normal update method is to close AZWA CANVAS, download the newer EXE, and replace the old EXE in the same folder.

**The Muse login sessions are not stored inside the EXE.** They are stored by Electron's persistent session partitions under the app's local user-data/session-data directory. Replacing only the EXE keeps that directory intact, so Muse sessions should remain signed in after an update.

To preserve sessions across updates, the project must keep all of these stable:
- Electron `appId`: `id.azwacanvas.pc`
- Electron `productName` / app name: `AZWA CANVAS`
- Existing account IDs and their persistent partition names, especially the first two legacy partitions.
- The app's user-data/session-data location.

Do not uninstall, clear AZWA app data, delete the app's user-data folder, use a "reset data" option, or rename account IDs/partition IDs during an update. A Muse-side logout, password reset, session expiry, or security challenge can still require a new login; no application updater can prevent those events.

### Portable update steps

1. Close AZWA CANVAS completely.
2. Download the new portable EXE from the latest approved GitHub Actions build.
3. Keep a copy of the old EXE until the new one has opened successfully.
4. Replace the old EXE with the new EXE, preferably in the same folder and under the same filename.
5. Open the new EXE. Do not delete the AZWA data folder in Windows AppData.
6. Check Panic and Kero. If Muse itself has expired a session, sign in only for that affected account.

### Automatic update limitation

The electron-builder `portable` Windows target is designed for no-install distribution and its normal update path is manual. The standard `electron-updater` auto-update path supports Windows NSIS installers, not the portable target. A custom in-app portable updater can be added later, but it needs an update download channel that the app can access safely.

The source repository is private, so do not embed a GitHub Personal Access Token in the desktop app just to fetch private build artifacts. For now, portable EXE replacement is the safer option. A true one-click updater can be revisited if a suitable approved update channel is configured or if IT permits a per-user NSIS installer.

## Privacy and security

- Muse opens directly at https://muse.ai/ inside AZWA CANVAS.
- AZWA does not ask for Muse passwords in its own forms and does not copy cookies or auth tokens to settings.
- Token reader only inspects visible text on Muse's own origin while the user is on its Usage page.
- Account names, theme, and token summaries are saved locally in the current Windows user's application data folder.
- Each account has its own persistent session partition.
- Renderer uses context isolation and sandboxing; embedded Muse views do not receive the AZWA preload bridge.
- No AZWA cloud backend receives private account data.
- Run the portable executable only if permitted by workplace IT policy.

## Test checklist

1. Open Panic and sign in directly on the Muse page inside AZWA.
2. Open Muse Menu > Settings > General > Usage for Panic.
3. Click Kero in the always-visible sidebar and sign in separately; open its Usage screen too.
4. Return to Dashboard and press Refresh token.
5. Confirm remaining-token values and percentages match the Muse Usage page for each account.
6. Switch between Panic and Kero, confirm sessions remain separate, and check timers continue while switching.
7. Close and reopen AZWA, confirm sessions remain available.
8. For an update test, replace only the EXE with a newer build and confirm both sessions remain available.

Media Downloader, Broadcast, Approval, Skill transfer, automatic login detection independent of Usage, and backup are not enabled in this PC build.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve upstream copyright and GPL-3.0 notices. Third-party components retain their respective licenses.
