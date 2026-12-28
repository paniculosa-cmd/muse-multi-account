# AZWA CANVAS PC Desktop

Windows portable desktop workspace derived from Ruang Muse under GPL-3.0.

## v0.5: immersive workspace and Chat Gabungan

- Full workspace mode hides the duplicated AZWA header, account title, tabs, and footer so the embedded Muse view uses nearly all available vertical space. The account sidebar stays visible for one-click switching.
- Chat Gabungan provides one inbox containing the Main Chat and recognizable chat/side-chat links from each opened Muse account, tagged with its source account.
- Selecting an inbox item switches to the correct account's existing session and opens that Muse conversation inside AZWA.
- The inbox reads conversation labels and same-origin navigation links only. It does not copy message contents or merge the separate Muse account histories into one stored transcript.
- Account sessions remain isolated by persistent Electron partitions.

## v0.4 account navigation

- Sidebar lists configured accounts only; it no longer displays ten empty slots.
- First run uses two account labels: Panic and Kero.
- Add further profiles up to ten from the sidebar or Accounts page.
- Each profile uses a stable, distinct persistent Electron session partition.
- Existing first and second profile partitions from the prior desktop preview are preserved.
- Dashboard shows elapsed workspace duration since the account was first opened during the current app run.
- Token usage remains unavailable unless the Muse Settings > General > Usage page presents readable values. Last successful usage reading is cached locally.

## App updates without signing in to Muse again

The PC build is distributed as a Windows portable EXE. Close AZWA, replace only the EXE, and reopen it. Persistent Muse sessions live in Electron's separate app data/session partitions, not inside the EXE.

To preserve sessions, keep the appId, productName, app data directory, account IDs, and partition names stable. Do not clear the AZWA app data folder. Muse can still expire a session or require reauthentication for its own security reasons.

Portable EXE updates are manual. A standard Electron auto-updater requires a supported installer/update channel; this project keeps the portable target to avoid requiring installation on the office PC.

## Privacy and security

- Muse opens inside AZWA through Electron WebContentsView.
- AZWA does not ask for Muse passwords and does not copy cookies or authentication tokens into settings.
- Chat Gabungan reads only same-origin chat labels and links from the visible Muse interface; message bodies are not stored by AZWA.
- Local renderer uses context isolation and sandboxing. Embedded Muse pages do not receive the AZWA preload bridge.
- No AZWA cloud backend receives private account data.
- Run the portable executable only if permitted by workplace IT policy.

## Validation checklist

1. Open Panic and Kero; sign in directly on the Muse page in each partition.
2. Switch accounts repeatedly and verify the sessions remain separate.
3. Click Layar Penuh and verify the Muse view fills the workspace while the sidebar remains available.
4. Open Chat Gabungan, refresh the list, and check each chat is labelled with the correct account.
5. Open a chat row and verify it opens in the corresponding account workspace.
6. Replace only the portable EXE with a later build and verify sessions remain available.

Token integration, verified login detection independent of Usage, Media Downloader, Broadcast, Approval, Skill transfer, and backup remain limited or pending further testing.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve upstream copyright and GPL-3.0 notices. Third-party components retain their respective licenses.
