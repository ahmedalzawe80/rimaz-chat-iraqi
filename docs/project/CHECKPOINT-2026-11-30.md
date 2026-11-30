# Rimaz checkpoint — 2026-11-30

## Verified candidate status

- Repository: `ahmedalzawe80/rimaz-chat-iraqi`.
- Working branch: `review/rimaz-clean-integration-2026-11-27`.
- Reviewed head: `5826e83b15b41d18d066beabd9c011d71cb2b57e`.
- PR #9 remains open, draft, and unmerged: https://github.com/ahmedalzawe80/rimaz-chat-iraqi/pull/9
- PR base remains `safety/validate-and-backup-before-sync`; do not merge, retarget, publish, or deploy without explicit approval.
- Exact-head validation on `5826e83b15b41d18d066beabd9c011d71cb2b57e` passed:
  - Push run https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/46365973397 — success.
  - Pull-request run https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/46365979444 — success.
  - The workflow includes locked dependency installation/tree verification, JavaScript syntax checks, project regression tests, production Docker build, and constrained HTTP/Socket.IO smoke tests.
- These CI results are isolated test-container evidence, not measurements from the live Deplexo service.

## Recent root-cause work

- Public-upload cleanup is reference-aware: files are removed only after durable database changes and only when no remaining database reference points to them.
- Message retention now removes media for evicted public messages only after the updated message list is durably saved; failed saves preserve the previous state and media.
- Shutdown message flushing follows the same commit-before-cleanup rule.
- Admin single-message deletion, announcement publication/retention, explicit announcement removal, and startup expiry cleanup now collect affected media and clean it only after successful persistence.
- Startup expiry matching covers both the current `announcementId` field and legacy ID-prefix references.
- Regression coverage checks cleanup ordering and verifies that failed persistence does not unlink media.
- Earlier reviewed resource and durability work remains in the branch: bounded in-memory caches/queues, presence indexes and cleanup, durable atomic database writes, backup media snapshot safety, restore-preview cleanup, and transient session/timer cleanup. See prior checkpoints and audit records for detailed history.

## Repository structure review

- The recursive Git tree at this head contains no nested `rimaz-chat-iraqi-main/`, tracked generated release ZIP, `node_modules/`, or `coverage/` tree.
- Runtime entry points remain at the root; documentation is grouped under `docs/`, reusable server helpers under `lib/`, smoke tooling under `scripts/`, and browser assets under `public/`.
- The root and `public/` HTML entry files are intentional synchronized copies; regression tests enforce parity. The duplicate Google verification files serve separate paths.
- Identical gift/smiley asset bytes are not sufficient grounds for deletion: filenames participate in dynamic catalog IDs and may be referenced by persistent user data. Do not remove or rename them without a verified migration and reference audit.
- Historical audit/checkpoint files are evidence and should remain clearly indexed rather than deleted as clutter.
- The previous structure guide's “latest checkpoint” pointer needs to refer to this 2026-11-30 checkpoint; that navigation correction is recorded in the accompanying documentation update.

## Remaining release / production gates

1. Obtain a provider-confirmed independent backup of the Deplexo persistent volume.
2. Perform an isolated restore test covering database and media, including recovery generations and the historical missing-media investigation.
3. Complete browser/device staging checks, including WebRTC/TURN behavior.
4. Obtain representative Deplexo restart/OOM and memory evidence under realistic load.
5. Confirm trusted-proxy configuration with the hosting provider.
6. Recheck PR base/mergeability before any integration decision.

## Safety boundary

- No live Deplexo filesystem or persistent-volume access was performed.
- No production database, uploads, private media, backups, hosting configuration, or live service was changed.
- CI container memory readings must not be presented as proof of live-host OOM resolution.
- Keep PR #9 draft and unmerged until release gates are satisfied and the user explicitly approves promotion.


## Diagnostic continuation candidate — 2026-11-30

- A separate review branch `review/media-integrity-and-memory-diagnostics-2026-11-30` was created from production `main` at `b305cb9a4ca700b9e1a5e9453a2df245256e3c9b`.
- The candidate adds a read-only, permission-gated media-reference integrity report and a bounded 30-second memory sample history for the existing health page.
- These are evidence-gathering changes only. They do not repair, delete, recreate, or alter production media or database records.
- Full regression, syntax, Docker, and constrained smoke validation is pending. Keep the branch unmerged and do not deploy or modify the live volume under this checkpoint.
