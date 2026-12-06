# Phone Host reference implementation checkpoint — 2026-12-06

## User-approved working rules

- Use the uploaded recording `SVID_20261205_235028_1.mp4` (about 120.5 seconds) as the visual and workflow reference. Reattach it in a future conversation if the attachment is no longer available.
- The user explicitly rejects patchwork, temporary overrides, and random visual changes. Make structural, maintainable changes; preserve working features and existing permission enforcement.
- Do not deploy, restart production, replace persistent data, or merge to `main` without explicit user approval.

## Video-derived requirements

- The login/entry page has the site identity and wide image banner before entering chat. These must remain distinct from member/rank/chat banners.
- Site logo and login banner must be manageable through one `إدارة الموقع` entry: upload, preview, replace, delete, and enable/disable the login banner.
- The black in-chat strip with the letter `R` is not the requested banner and must not appear after entering chat.
- Admin navigation is a vertical sidebar on the left. Selecting an item displays its section in the content area on the right.
- Keep existing functions, permission gates, server authorization, owner/higher-rank protections, and data safety. Do not duplicate already-working operations.

## Repository baseline

- Repository: `ahmedalzawe80/rimaz-chat-iraqi`
- Base: `main` at `7149e6496e4c72e5146211c63475d1b435af6b42`
- Existing audit `docs/audits/LEGACY-ADMIN-COMPARISON-2026-12-05.md` records the earlier PR #29 merge and 486 passing tests, while noting production deployment and live visual verification were not confirmed.
- The audit confirms the current UI previously used horizontal admin tabs and contained both a site settings section and a separate site identity tab. Existing site asset upload/delete routes and `site_identity_manage` authorization are already present.

## First implementation stage completed on a development branch

Branch: `feature/phonehost-reference-structural-fixes`

Open PR: #30 — https://github.com/ahmedalzawe80/rimaz-chat-iraqi/pull/30

Changed files:
- `index.html`
- `public/index.html` (kept byte-identical to root entry)
- `tests/admin-navigation.test.js`

Changes:
1. Replaced the horizontal three-column admin tab grid with a left vertical sidebar and right content panel using the existing navigation and section-rendering functions.
2. Added active-section highlighting when a sidebar item is selected.
3. Consolidated the visible site identity entry under `إدارة الموقع`. The dedicated `site_identity_manage` permission and existing upload/delete endpoints remain unchanged. Identity-only staff are routed to the identity controls without being granted site-admin settings access.
4. Removed the in-chat `chatSiteBrand` strip, its R fallback, related CSS, and dead DOM update code. Login-page logo and banner handling remain in place.
5. Added regression assertions for the sidebar layout, consolidated navigation, and removal of the in-chat strip.

## Verification state

- Confirmed root `index.html` and `public/index.html` have identical blob hashes after the changes.
- Static source checks confirmed the vertical grid/sidebar structure, active tab handling, single site entry, absence of in-chat brand/R references, and preservation of login logo/banner references.
- At the initial checkpoint the pull request was open and unmerged. Current PR state must be read from GitHub metadata. No production deployment or restart has occurred.
- At the initial checkpoint GitHub Actions results were not yet available. A later pre-continuation PR head passed CI, but that result does not validate subsequent commits; see the continuation notes below.
- Browser/device visual verification is still required.

## Next steps

1. Obtain CI results for PR #30 and fix any failures before further implementation.
2. Verify the sidebar at phone and desktop widths, including scrolling and permission-filtered tabs.
3. Verify site logo and login banner upload, preview, replacement, deletion, and activation/deactivation from the single `إدارة الموقع` entry, including identity-only delegated roles.
4. Continue comparing the remaining controls in the recording with existing Rimaz routes. Add only genuinely missing, well-defined functionality; do not duplicate working functions.
5. Review bots, backup/restore, maintenance, wall, member, and room tools against the exact video interactions.
6. Keep production release behind explicit approval and a verified persistent-volume backup/restore drill.

## Detailed recording review — 2026-12-06 continuation

The recording was reopened and sampled at the actual admin interactions (approximately 42–120 seconds). This review supersedes any assumption that every legacy section already maps to the existing Rimaz bot settings.

### Confirmed navigation and workflows

- The visible core sidebar order in the recording is: الحالات، الأعضاء، الوهمي الناطق، الحظر، الصلاحيات، فلتر، الغرف، الاختصارات، الاشتراكات، الرسائل، إدارة الموقع، إضافات، خروج.
- The «الوهمي الناطق» screen is a virtual-account/profile manager: the captured form shows bot name, status, image, room, rank/color and country fields, with a table containing image/name/rank/country/room/IP columns. This is not the same feature as Rimaz built-in command bots (welcome, anti-spam, games, statistics, admin commands).
- The initial PR accidentally labelled the built-in command-bot settings as «الوهمي الناطق». This has been corrected: the existing command-bot settings entry is now labelled «إدارة البوتات» and placed directly after «الإعلانات», preserving the user's earlier placement requirement. Do not claim the virtual-account manager is implemented; it remains a distinct missing feature requiring a safe data model, CRUD API, permissions, and runtime behavior review.
- The site-management view in the recording contains site logo, login banner, default avatar(s), and room image controls; the existing Rimaz site settings area already has matching asset operations, and the PR consolidates the logo/login banner entry while preserving their existing server-side permission checks.
- The «إضافات» area in the recording contains rank/member artwork, smileys, and gift icons. The current PR groups those existing tools under the add-ons navigation entry while preserving their underlying permissions.
- The mobile sidebar width was increased from 27% to a 36% responsive track capped at 220px (minimum 120px), because the prior 27% track was visibly narrower than the reference. Root and public HTML remain byte-identical.

### Control-center gaps exposed by the recording

At approximately 81 seconds, the recording shows a separate operational control panel with controls for clearing the audit log, filter log, name-detection log, private files, wall content, restarting chat, pinning the wall/members, reconnecting, adding a banner, creating/restoring backups, a repeat-count field, and radio-link management.

- Existing Rimaz functionality must be mapped one by one before adding anything. Backup creation/history and radio URL settings already exist in other areas; do not duplicate them.
- A global private-file purge must not be added until reference ownership and active-conversation retention are proven. Per-reference cleanup already exists.
- Restart-chat semantics, the repeat-count target, and the exact pin-wall/pin-members operations are not sufficiently defined by the video frame alone. Do not implement destructive or ambiguous actions by guessing.
- The current control_center_manage route is for site-module switches; it is not by itself equivalent to the operational controls shown in the recording. In the captured view these maintenance controls appear within the long «إضافات» section, below the artwork/smiley/gift tools. The operational panel requires a dedicated route/UI audit.

### Current verification boundary after continuation commits

- Root index.html and public/index.html were fetched again and confirmed to have identical blob hashes after the responsive-sidebar and bot-label/order changes.
- Earlier PR-head CI had passed on commit fbedaacb8d654b80f22e40430fe3475066c4e00c before the continuation changes.
- The branch has received further source and documentation commits after the earlier successful CI run. No workflow run was returned for the current PR head at the time of this checkpoint. Do not claim the latest head has passed CI until verified.
- PR #30 remains open and unmerged. No production deployment, restart, or persistent-data operation has occurred.

### Next implementation priorities

1. Audit and design the separate «الوهمي الناطق» virtual-account feature from its captured fields and list, without reusing the command-bot settings API.
2. Compare the operational control panel controls against existing routes and permission gates; implement only clearly defined missing actions.
3. Verify the new sidebar width/scrolling and all permission-filtered tabs at phone and desktop sizes.
4. Run CI against the exact latest head and resolve any failures before considering merge.

### Additional confirmed feature gaps from the recording

- Members: the reference member section visibly includes automatic membership deletion controls as well as search. Current Rimaz adminUsers() exposes like management and account search only. The audit confirms lastLoginAt groundwork exists but there is no safe inactivity-retention policy, owner-only preview, or deletion transaction. Do not implement automatic deletion without a retention policy and preview/confirmation workflow.
- Filter: the reference exposes three separate lists/actions: permitted words, prohibited words, and monitored words. Current Rimaz chatFilter stores only enabled + words and blocks matching terms in public/private messages. Allowlist precedence, monitoring behavior, log retention, and visibility need to be specified and tested before extending message-policy.
- Add-ons: the recording's long «إضافات» section combines artwork/smiley/gift asset catalogs with maintenance controls. Rimaz currently groups artwork, smileys, and gift tools under the add-ons entry, but operational controls are distributed across audit, wall, backup, site settings, and other tabs; some reference actions are absent. Consolidate access only after mapping each existing endpoint and permission, not by duplicating routes.
- Operations mapping: audit-log viewing/export exists but a clear-all operation was not found; current filter has no separate monitored-word log; no name-detection log clear action was found; wall clear exists; member reconnect exists; chat-banner management exists; backup create/restore exists; radio playback accepts a single station URL. Global private-file purge, restart-chat, wall/member pin operations, and repeat-count semantics remain missing or ambiguous and must not be guessed.

### Implementation status note

- The responsive sidebar sizing and bot-label/order correction are source changes on the PR branch. The existing bot-settings tab is separate from the missing virtual-account manager and appears after announcements.
- CI success reported earlier applies to the pre-continuation PR head only. No successful CI result is currently confirmed for the latest PR head; retain this as a release blocker until GitHub reports checks for the exact current head.


### Regression-test correction — 2026-12-06

- CI on PR head `ff56dbe6acafda7b76c4c9e3439e96d18430448a` exposed one failing assertion in `tests/admin-navigation.test.js`: the expected core sidebar order incorrectly inserted the existing command-bot tab between members and moderation.
- The recording's «الوهمي الناطق» is a separate virtual-account manager, while Rimaz's built-in command-bot controls must remain directly after announcements as previously requested. The source navigation was already arranged that way; the test incorrectly conflated the two features.
- Corrected the regression assertion to check only the reference core sections and leave built-in command-bot ordering to its dedicated test. Fix commit: `0ba409192979f7bee92c796d4ad57b001cccdd4d`.
- The failing CI run reported 489/490 tests passing; the only failure was this ordering assertion. A fresh CI run for the fix commit has not yet appeared. Do not mark CI green until the exact head is checked.


### Latest verification and next-stage design — 2026-12-06

- Latest PR head at this update: `329dd4ca2f17fb5b67a3aa96aecc65ad308c081c`.
- GitHub Actions on that exact head completed successfully: Node.js verification and Validate Rimaz Project. The project workflow completed dependency-lock validation, production dependency vulnerability audit, JavaScript syntax checks, regression tests, production container build, and HTTP/Socket.IO smoke test. Release archive job was skipped by workflow conditions.
- PR #30 remains open and unmerged. No production deployment or restart has occurred.
- Added `docs/project/VIRTUAL-ACCOUNTS-DESIGN-2026-12-06.md` to define the separate «الوهمي الناطق» feature before coding. This avoids conflating it with `db.botSettings`, command bots, or daily messages.
- The design uses a separate bounded `db.virtualAccounts` model, dedicated `virtual_accounts_manage` permission, transactional CRUD, visible automated labels, no fake IP, no user/session records, and manual speech as the initial safe mode. Scheduled speech is deferred until rate limiting, duplicate suppression, and emergency disable are implemented and tested.
- This design document is not an implementation claim. Virtual-account CRUD, presence rendering, and speech runtime remain unimplemented.


### Virtual-account implementation — 2026-12-06

- Added `db.virtualAccounts` as an independent collection, initialized for existing databases and normalized at startup against the current room list.
- Added `virtual_accounts_manage` to the rank permission catalogue and advanced the permission schema to version 15. It is not aliased to `bots_manage`.
- Added `lib/admin/virtual-account-policy.js` and `lib/admin/virtual-account-routes.js` with a 50-account cap, unique normalized names, room/rank/status/color validation, same-site public image path validation, stable IDs, owner/delegated authorization, transactional CRUD, rollback on failed persistence, and post-commit update events.
- Added the «الوهمي الناطق» admin tab after members and before moderation, with create, edit, enable/disable, and delete controls. Built-in command bots remain directly after announcements.
- Added permission-gated manual speech through the durable public-message queue, with the chat filter, a 500-character cap, a 10-second per-account cooldown, and an explicit «حساب افتراضي» display label. This is message delivery only; presence is projected separately and does not register a human member or session.
- Added focused policy/route/presence tests and navigation/permission regression checks. Added an in-panel virtual-account image upload, preview, and replacement flow using the existing image validation and durable storage pipeline, including rollback cleanup and safe old-image retirement. Added a separate public presence projection for enabled, non-offline accounts in both the authenticated «المتواجدين» list and public entry-page online list. Virtual entries carry an explicit label, rank color, avatar, status, and room; they are not inserted into user/guest/session stores and do not change human counts or room occupancy. Scheduled/autonomous speech remains intentionally disabled.
- This remains an unmerged development PR. CI passed on the preceding implementation head `1a556cd6fcbc918c3f7a036f495de03ad179555b`; the new presence changes require a fresh exact-head CI run. No production deployment, restart, or live database change occurred.


### Chat-filter audit and completion — 2026-12-06

- Audited the existing filter implementation and found that the UI referenced a missing `saveChatFilter()` handler; restored the permission-checked save flow.
- Expanded the filter data model with allowed, blocked, and monitored lists while preserving legacy `words` as a blocked-list alias.
- Allowed phrases exempt only blocked-term occurrences they fully contain; monitored terms permit delivery and create a bounded admin-only metadata log. The log stores no message body and does not store the recipient of private messages.
- Connected monitoring to public HTTP, Socket.IO, private, and virtual-account message paths. The monitor log is capped at 200 records; each list is capped at 200 entries and each phrase at 60 characters.
- Added tests for allowlist and monitoring behavior. Exact-head CI passed on implementation commit `a519562b9567b9f1e4746c06b3e7d49f72682091`: Node.js verification and the full validation workflow passed, including regression tests, dependency audit, JavaScript syntax, production container build, and HTTP/Socket.IO smoke test. This checkpoint-only documentation update creates a newer head and must receive its own CI result before merge.


### Operational admin review — 2026-12-06

- Reviewed the control-center module toggles against server enforcement for the wall, private chat, voice rooms, video calls, and gifts; the reviewed feature paths enforce the corresponding module state server-side.
- Wall controls were rechecked end-to-end. Each operation has its own permission, protected owner posts are preserved for non-owner administrators, state changes and deletions roll back on failed persistence, and removed media is retired only after commit. Updated UI confirmation copy to accurately describe owner-post protection.
- Corrected the outer `requireAdmin` permission map for managed backup snapshots: `/api/admin/backup/snapshots...` now maps to `backup_manage` before the legacy `/api/admin/backup/` `site_admin` rule. This restores the dedicated permission promised by the UI and route module without broadening legacy full backup/restore access.
- Added focused tests for route permission ordering and wall state/cleanup behavior. Latest code CI is running; the Node.js verification job has passed, while the full container validation is still in progress at this checkpoint.
- Destructive controls not sufficiently specified by the reference evidence remain deferred: inactive-account bulk deletion, global private-media purge, and process restart. No data retention policy was invented and no production process is restarted.

- Corrected the central route map for full TAR.GZ restore as well: preview and confirm now require `site_admin` at the outer `requireAdmin` gate, consistent with the restore module's own authorization. Added a regression assertion alongside the managed-snapshot permission test.

- Tightened the gift-module read boundary: when the site-level gifts module is off, authenticated chat-tool responses now return empty regular/VIP gift catalogs while preserving shortcuts and smileys. The admin catalog-management view remains a separate capability; sending gifts is still server-blocked while the module is disabled.


### Final exact-head CI result — 2026-12-06

- Exact application-code head: `8f128881dcdc6f77e4ae58d2e1f243ed0403abe8`.
- GitHub Actions PR workflows #322 (Node.js verification) and #2620 (full validation) both completed successfully.
- Regression suite: **513 passed, 0 failed**. Dependency tree, production audit (**0 vulnerabilities in configured production scope**), JavaScript syntax, Docker build, and production-container HTTP/Socket.IO smoke all passed.
- Constrained container smoke used a 128 MiB memory limit; observed cgroup peak was 78,139,392 bytes, with OOM/OOM-kill counters at zero.
- Root and public browser entry files remain byte-identical. A real-device visual check and explicit merge/deployment approval remain outstanding.

### Permission-race hardening and exact-head validation — 2026-12-06

- Audited administrative mutations that performed an authorization check before entering the serialized persistence queue. A permission revoked while the request waited could otherwise remain effective for that queued write.
- Added authorization rechecks inside the persistence transaction for managed snapshot creation; virtual-account create/update/delete and image replacement; shortcut/smiley catalogue writes; control-center module updates; wall stop/restart/clear/member-post deletion; site settings and site-identity asset/banner operations; and chat-filter settings/monitor-log operations.
- Virtual-account create/update/delete now also re-read the current collection inside the lock before validating or applying changes, preventing queued writes from applying against a stale collection snapshot. Rejected image writes remove only the newly uploaded unreferenced file.
- Extracted the chat-filter administrative endpoints into `lib/admin/chat-filter-routes.js` so their authorization, rollback, and monitoring-log behavior can be tested directly. Kept the existing audit-log read/clear endpoints registered in `server.js`; audit clearing still preserves a durable single-entry marker and rechecks `audit_clear` inside the transaction.
- Added regression tests for permission revocation while queued across snapshot creation, virtual-account operations, chat-tools catalogue writes, control-center updates, wall actions, site settings/identity changes, and chat-filter writes.
- An intermediate CI run caught a static test that still expected the chat-filter route implementation inline in `server.js`, and also caught the audit-log registration being included in an overly broad extraction range. Restored the audit endpoints, updated the static assertion to check the new module boundary, and reran CI. No production changes were made.
- Latest exact PR head: `d77a81278edc0a4ddd53726eb710bbb83630be94`.
- GitHub Actions on that exact head: Node.js verification run **#413** and full validation run **#2711** both completed successfully. The Node suite reports **543 passed, 0 failed**. The full workflow passed dependency-tree verification, production dependency audit (**0 vulnerabilities**), syntax checks, Docker build, and HTTP/Socket.IO production-container smoke.
- Constrained container smoke used a 128 MiB memory limit; cgroup peak was **82,644,992 bytes**, and OOM/OOM-kill counters remained **zero**.
- Root and public entry files remain byte-identical. PR #30 remains open and unmerged. Real-device visual verification, merge approval, and production deployment remain outstanding. No production restart, deployment, merge, or live-data mutation was performed.

### Operational add-ons maintenance hub — 2026-12-06

- Reorganized the «إضافات» panel into permission-filtered maintenance groups: audit log, chat-filter monitor log, wall, members/virtual accounts, site settings/connectivity, and add-ons.
- Exposed existing safe maintenance actions directly in the hub: clear audit log (requires `audit_clear` and preserves a durable audit marker), clear chat-filter monitor metadata (requires `chat_filter_manage` and leaves filter rules unchanged), and clear wall posts (requires `wall_clear`; non-owner administrators cannot remove owner posts).
- Embedded the existing managed database snapshot editor for users with `backup_manage`; it reuses the existing snapshot endpoints and confirmation flow. No duplicate maintenance APIs were added.
- Kept member reconnect within the existing member profile action and only described it as part of member management. Site identity-only administrators are shown the identity/banner entry, not the site-admin-only radio settings.
- Added `audit_clear` to the shared Add-ons tab access policy so a role with that specific capability can reach the corresponding maintenance action.
- Root `index.html` and `public/index.html` were fetched again and confirmed byte-identical.
- Exact application-code head `19e668bc0634d80d0d12bd338c47f472874b9833` passed Node.js verification run **#423** and full validation run **#2721**. Regression suite: **543 passed, 0 failed**. Dependency audit, JavaScript syntax, Docker build, and HTTP/Socket.IO production-container smoke all passed. The 128 MiB container smoke peaked at **121,704,448 bytes**; OOM, OOM-kill, and OOM-group-kill counters were all zero.
- Still intentionally deferred: global private-file purge, chat process restart/redeploy, wall/member pin operations, repeat-count behavior, and name-detection log controls because their exact semantics or safe policy are not established by the reference. Radio URL management remains in site settings; the reference's global login-banner toggle remains in site identity settings.
- PR #30 remains open and unmerged. No production deployment, restart, or data mutation occurred. Real-phone visual verification remains outstanding.
