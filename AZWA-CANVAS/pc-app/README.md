# AZWA CANVAS PC Desktop

Windows portable desktop workspace derived from Ruang Muse under GPL-3.0.

## v0.6: quota dashboard refresh

Dashboard redesigned into per-account cards modeled on the supplied reference image:
- Account name, workspace-open state, and in-session active timer.
- Muse weekly allowance with percentage used and personal reset date when visible.
- Additional tokens remaining, percent used, and no-expiration label when Muse displays it.
- Per-account manual refresh button and global Refresh all.
- Automatic refresh enabled by default every five minutes; can be disabled on Dashboard.
- The auto-check uses a hidden BrowserWindow sharing the same account's persistent session partition, opens Muse Settings > General > Usage through visible UI controls, reads the displayed quota labels, then closes. This does not navigate or interrupt the user's active chat WebContentsView.
- No private or undocumented quota API is called; no cookies, passwords, or auth tokens are read or copied.
- Latest successful quota summary is cached locally. Last retrieved time is shown on each card.
- If the Muse UI layout changes or account is not authenticated, the card shows the last known data or a not-available state; it never fabricates zeros or estimates.

## Important behavior

The automatic checker reads information visible on Muse's own Settings > General > Usage page. It is not a guarantee that every UI revision can be read: the Menu and Settings labels must remain detectable. If automatic checking fails, the card shows the reason and the app keeps the last successful reading. The chat window is not moved away from the conversation.

The weekly allowance and Additional tokens are separate Muse usage categories. The weekly allowance has a reset time; additional tokens are account-bound and, under Meta's current help documentation, purchased/promotional additional tokens do not expire and cannot be transferred between accounts. Check the account's own Usage screen for its current values.

## v0.5: immersive workspace and Chat Gabungan

- Full workspace mode hides the duplicated AZWA header, account title, tabs, and footer so the embedded Muse view uses nearly all available vertical space. The account sidebar stays visible for one-click switching.
- Chat Gabungan provides one inbox containing the Main Chat and recognizable chat/side-chat links from each opened Muse account, tagged with its source account.
- Selecting an inbox item switches to the correct account's existing session and opens that Muse conversation inside AZWA.
- The inbox reads conversation labels and same-origin navigation links only. It does not copy message contents or merge histories into a transcript.

## v0.4 account navigation

- Sidebar lists configured accounts only; it no longer displays ten empty slots.
- First run uses two account labels: Panic and Kero.
- Add further profiles up to ten from the sidebar or Accounts page.
- Each profile uses a stable, distinct persistent Electron session partition.
- Existing first and second profile partitions from the prior desktop preview are preserved.
- Dashboard shows elapsed workspace duration since the account was first opened during the current app run.

## App updates without Muse re-login

The Windows portable EXE can be replaced without deleting the user-data/session-data folder. Persistent account sessions live in Electron's app data directory, not inside the EXE. Keep the appId, productName, app data folder, account IDs, and session partition names unchanged. Muse can still expire a session or require reauthentication for its own security reasons.

## Privacy and security

- Muse opens inside AZWA through Electron WebContentsView.
- AZWA does not ask for Muse passwords and does not copy cookies or authentication tokens into settings.
- The quota checker uses a hidden window with the same local account session; it performs UI navigation to Settings/Usage and reads displayed quota text only.
- Checker windows have Node integration disabled, context isolation and sandbox enabled, and optional browser permissions denied.
- Local renderer uses context isolation and sandboxing; embedded Muse pages do not receive the AZWA preload bridge.
- No AZWA cloud backend receives private account data.
- Run the portable executable only if permitted by workplace IT policy.

## Validation checklist

1. Build v0.6.0 and open it.
2. Open Panic and Kero once and confirm each account has its correct Muse session.
3. Use Refresh on Panic and Kero cards; verify weekly percentage, reset date, additional token balance, and retrieved time against the visible Muse Usage screen.
4. Leave AZWA open for at least five minutes and verify Auto refresh updates the card when possible without changing the active chat page.
5. Switch accounts and verify session separation.
6. Replace only the EXE during a later update and verify sessions remain available.

Proxy status, execution method, job counts, Media Downloader, Broadcast, Approval, Skill transfer, and backup are not enabled in this PC build. They will be added only when there is a real data source and a tested implementation.

## License and upstream

Upstream source: https://github.com/yonschpnks/ruang-muse, release v1.3.1. Preserve upstream copyright and GPL-3.0 notices. Third-party components retain their respective licenses.


## AI Team Command Center (next milestone)

The old Chat Gabungan inbox is not the desired end state. See [AI Team specification](../AI-TEAM-ORCHESTRATION.md): the user is the director, mentions only the Muse account numbers/roles that should work, reviews a task/dependency preview, confirms dispatch, and receives role-labelled outputs in one local AZWA team conversation. Unmentioned accounts must remain idle. The example workflow uses Account 05 Team Leader -> Account 06 Copywriter -> Account 07 Graphic Designer; other accounts do not run unless the user asks. The command center is not a plain inbox and not a broadcast to all accounts.
