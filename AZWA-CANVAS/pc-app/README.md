# AZWA CANVAS PC Desktop

## v0.12.1 — Hotfix for account opening and New Chat

v0.12.0 exposed a runtime ReferenceError because IPC handlers referenced roomProvisionJobs but the shared map was not declared in the main-process module scope.

This hotfix:
- Declares one shared roomProvisionJobs Map at module scope.
- Makes that same queue available to Chat creation, Chat switching, Chat sending, account opening and workspace hiding handlers.
- Adds a regression test that verifies the declaration exists exactly once and precedes all five IPC handlers.
- Retains v0.12.0 group replies, per-room timelines, New Chat behavior and per-account Muse thread mappings.

The app version is 0.12.1. No account session partitions or AppData paths are changed. Existing user data should remain intact when replacing the portable executable.

## Build verification

GitHub Actions runs source syntax checks, browser tests, packages the Windows portable EXE, then uploads it as an artifact. A passing browser suite does not replace the final live test on signed-in Muse accounts.

## Previous version

v0.12.0 introduced per-room group timelines, per-account Muse thread mappings, New Chat and turn-boundary reply collection.
