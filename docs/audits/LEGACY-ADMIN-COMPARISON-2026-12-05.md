# Legacy Phone Host admin-panel comparison — 2026-12-05

Scope: compare the two supplied legacy Phone Host recordings against the current Rimaz admin UI and server routes on `admin-panel-structural-refactor`. This is a feature audit, not a mandate to copy the legacy layout or unsafe implementation details.


## Authoritative release checkpoint — after PR #29 merge

**This section supersedes older point-in-time labels below such as “not merged”, “CI pending”, or earlier test totals.** Those entries are retained as audit history and must not be read as the current repository state.

- PR #29 was merged into the repository default branch `main` on 2026-12-05. Merge commit: `3ca9912ca446379486fac5a14e416b48ded23012`.
- Post-merge GitHub Actions run `47566174275` completed successfully on that exact `main` commit. It ran `npm ci`, dependency-tree verification, production dependency audit, JavaScript syntax checks, the full regression suite, Docker image build, and the production-container HTTP/Socket.IO smoke test.
- Regression result: **486 passed, 0 failed**. The container smoke test also passed its HTTP, Socket.IO, media route, concurrent request, and 128 MiB memory-limit checks.
- The PR branch and code are merged; this does not mean the Deplexo production app has been redeployed or visually verified.

### Remaining release / product verification

| Item | Current state |
|---|---|
| Deplexo production deployment | Not confirmed. The repository contains no Deplexo deploy workflow, and no provider-side full-volume snapshot/export plus isolated restore drill has been verified. Do not claim the live site is updated based on GitHub merge alone. |
| Radio playback | URL validation, persistence, public settings, and user-initiated player are implemented and tested. Real stream playback still needs a valid provider URL and browser/device verification. |
| Inactive-account removal | `lastLoginAt` groundwork exists, but no retention policy, owner-only preview, or deletion transaction exists. Missing/invalid activity timestamps must never be treated as inactivity. |
| Private-file administration | Existing per-reference cleanup and startup cleanup exist. No global admin purge was added; active conversations and referenced media must be preserved. |
| Repeat count | Still undefined in the audited UI/routes; do not guess which action or value is repeated. |
| Restart chat | No owner-confirmed restart control was added. |
| Pin wall / pin members | Existing related functionality needs exact endpoint/UI mapping against the intended legacy action before adding controls. |
| Notification blocking | Member-level preference controls exist, but comprehensive suppression across every notification event type has not been proven. |
| Site identity visual details | Site logo, login banner, and one default avatar are implemented. Exact in-chat logo placement and the purpose of the second default-image control still need visual confirmation. |

### Production safety boundary

The merge changes source code on GitHub only. It does not authorize or perform a production restart, replacement of `/data`, or destructive cleanup. Deplexo's persistent volume must be independently snapshotted and its restore verified before production promotion. The application-level database/public-upload archive is supplementary and is not a full-volume backup; it excludes private-media files and transient private conversations.

## Classification

- **Present**: the capability already exists in Rimaz; do not duplicate it.
- **Present, different location**: it exists but is reached from another tab, profile form, or settings screen.
- **Partial / needs verification**: some behavior exists, but the legacy workflow is broader or current enforcement is incomplete.
- **Missing in audited paths**: no matching active UI + route was found in the inspected branch. Build only after confirming the intended behavior and data model.

## Legacy menu / site features

| Legacy item | Rimaz finding | Classification / action |
|---|---|---|
| Members and member profiles | Member list and active profile overlay exist. | Present |
| Rank permissions | Dedicated rank permission editor and server-side permission checks exist. | Present |
| Word filter | Dedicated filter tab/route exists. | Present |
| Rooms | Room administration includes create/edit/delete, lock/unlock, image, moderation. | Present |
| Shortcuts and smileys | Dedicated admin tools and routes exist. | Present |
| Subscriptions | Dedicated subscription administration exists. | Present |
| Announcements | Announcement management exists; timed broadcast is separately available. | Present, different entry points |
| Bots | Bot routes/settings existed behind an older entry point; PR #29 adds a dedicated tab after announcements, retaining the existing relative tab order and `bots_manage` server authorization. | Present in PR #29; not merged |
| Site title / description / keywords | PR #29 adds bounded editable metadata title/description/keywords fields and renders them into server-side SEO title, description, Open Graph, Twitter, and keywords metadata with HTML escaping. | Implemented on PR #29 branch; not merged |
| Theme/content/button colors | PR #29 adds validated global theme, content, and button color settings, applied through CSS custom properties while preserving profile-specific colors as a separate feature. | Implemented on PR #29 branch; not merged |
| Arbitrary JavaScript field | Not implemented. | Intentionally excluded: executing arbitrary admin-supplied JS is an avoidable stored-XSS/security risk |
| Backup / restore history | Database JSON and full TAR.GZ backup generation exist. JSON restore has preview/confirmation safeguards. PR #29 adds managed database snapshot history and a full archive restore flow with upload, isolated extraction, preview, explicit confirmation, database/media integrity checks, and journaled filesystem swap. | Partial; full restore flow is implemented on the PR branch but must pass the current PR-head CI and final operational review before release. Snapshot history remains separately permission-gated with `backup_manage`; full restore is owner/`site_admin` only. |

## Member-profile tools

| Legacy action | Rimaz finding | Classification / action |
|---|---|---|
| Kick / global kick / ban / mute | Existing member-action and room-moderation routes cover these actions with separate permissions. | Present |
| Unban / unmute | Separate room-moderation routes exist. | Present, separate routes from the combined member-action endpoint |
| Gift / VIP / likes | Existing member action and stats flows exist. | Present |
| Change member name/colors | Profile edit route supports display name, name color, font color, and background color. | Present |
| Rank assignment and duration | Existing rank assignment UI supports duration in days. | Present |
| Move member to room | Existing room-move flow exists. | Present |
| Delete avatar | Existing avatar deletion route exists with permission and owner protection. | Present |
| Custom member decoration | Separate member-decoration picker and route exist; this is not a banner. | Present |
| Personal banner | `/api/profile/banner` lets the signed-in account upload/delete its own `profile.banner`, gated by `personal_banner`. | Present, self-service only |
| Rank/chat banner | Rank-level chat banners are managed separately and are not an admin-assigned member banner. | Present, different feature |
| Site logo upload | PR #29 adds site-level logo upload with a dedicated `site_identity_manage` permission, validated image upload, persistent save/rollback, and old-file cleanup. The logo is applied to both the login brand mark and the live chat header; the running UI still needs visual verification. | Implemented on PR #29 branch; not merged. In-chat placement remains open. |
| Disable/enable private chat for one member | Added by PR #29 as a dedicated route and independent permission. | Present in PR #29; not merged |
| Disable/enable notifications for one member | Added by PR #29 as a dedicated route and independent permission. Current audit found notification suppression is not yet comprehensive across every notification type. | Partial in PR #29; broaden enforcement before calling global |
| Change member password | Added a dedicated `member_password_reset` permission and a password field in the active member profile. The server validates byte length, hashes with bcrypt cost 12, saves transactionally, revokes/disconnects current sessions, and binds new sessions to the credential version verified at login so an in-flight old-password login cannot survive a reset. | Implemented on PR branch; route/login/session tests added. CI passed at code head `8a5d67030a780d5766ad30e1b6df204b1460d298`: 483 tests, 0 failures. Owner remains protected. |
| Lock/unlock a member account | Added a dedicated `member_account_lock` rank permission and member-profile lock/unlock controls. The server persists `adminLocked`, protects the owner and higher ranks, removes all active member sessions transactionally, disconnects their sockets after commit, blocks normal and privileged login, and rejects stale HTTP sessions. | Implemented on PR branch; automated route/login tests added. CI at the current branch head is pending. |
| Force reconnect / disconnect a member session | Added a dedicated `member_reconnect` permission and an action on an online non-owner member profile. The server sends a targeted reconnect request to that member's active socket(s); the client reconnects using its existing session and rejoins the current room. The session itself is not revoked. | Implemented on PR branch; route tests cover permission, owner protection, online/offline behavior, and preservation of the session. CI passed at code head `8a5d67030a780d5766ad30e1b6df204b1460d298`: 483 tests, 0 failures. |
| Member announcement/notice | A direct notice flow exists separately from the profile action grid. | Present, different location |
| Font size / profile media styling | Name and color styling and avatar deletion exist; a complete per-member font-size control was not found in the audited active profile flow. | Partial; verify before implementing |

## Navigation and layout corrections

- Rimaz uses horizontal admin tabs rather than the legacy vertical sidebar. This is a layout difference, not a missing capability.
- The current active member profile action grid already groups moderation, gifts, avatar deletion, IP lookup, wall deletion, VIP, profile color, private-chat preferences, and notification preferences. Do not add duplicate legacy buttons when a working route already exists.
- Rank assignment, room move, and custom decoration are forms below the action rows, not missing buttons. Keep their existing permission gates and relative tab order.
- PR #29 adds the bot tab after announcements and separate private-chat / notification permissions without reordering the existing tabs.

## Non-regression constraints

- Do not change message count, private-message count, or online counter.
- Do not replace working modern Rimaz workflows merely to imitate legacy styling.
- Every new admin action must have a dedicated rank permission, be hidden when disabled, and be independently enforced by the server.
- Preserve owner and higher-rank protections, transactional persistence/rollback, and uploaded-file cleanup.
- Do not deploy or merge this audit batch without explicit approval.

## Extended video audit — 120-second recording

The following controls were visible in the newly supplied recording. They are tracked separately from the earlier screen audit; an item is not considered implemented merely because a similarly named tab exists.

### Site identity and appearance

| Video control | Current Rimaz finding | Status / implementation notes |
|---|---|---|
| Upload site logo | PR #29 now provides a site-level asset endpoint and upload control with dedicated `site_identity_manage` rank permission. Login brand mark and live chat header use the uploaded image. | Implemented on PR #29 branch; not merged. Exact in-chat placement remains open. |
| Upload wide site/login banner | PR #29 adds a separate site-level login-banner upload and applies it to the login hero image. | Implemented on PR #29 branch; not merged. Separate from member/rank/chat banners. |
| Upload default user image(s) | PR #29 adds one site-level default-avatar asset and uses it when a profile has no custom avatar. The video’s second default-image control remains ambiguous. | One default avatar implemented on PR #29 branch; second image role unresolved. |
| Page title, description, keywords | Admin-editable bounded fields are persisted and used by server-rendered SEO metadata with escaping and safe fallbacks. | Implemented on PR #29 branch; not merged. |
| Global template/content/button colors | PR #29 adds validated global theme/content/button color fields and applies them to the shared chat theme surfaces. | Implemented on PR #29 branch; not merged. |
| Daily message interval | The welcome-message editor stores a bounded interval (1–1440 minutes); the server scheduler rotates enabled daily entries into the public room and persists before broadcasting. | Implemented on PR #29 branch; tests authored but not executed. Room entry-like threshold is implemented separately per room. The profile, private-chat, avatar, microphone, notification, and private-media/call thresholds are now configurable in site settings and enforced by the server. |
| Per-action like thresholds | Added six bounded settings: name/status (`profile`), private text chat (`privateChat`), avatar, room microphone, notifications, and private media/calls. Defaults preserve current behavior: 0 for profile/private chat, then 10/30/400/500 for the existing gates. The server enforces each threshold in profile routes, conversation APIs, private-message/typing sockets, media uploads, mic controls, notification sends, and call signaling. | Implemented on PR #29 branch; tests authored but not executed. |
| Arbitrary JavaScript field | Not present in Rimaz. | Intentionally excluded: running administrator-supplied JavaScript would introduce stored-XSS and account-takeover risk. |

### Extensions and maintenance controls

| Video control | Current Rimaz finding | Status / implementation notes |
|---|---|---|
| Delete private files | Existing private-media lifecycle and cleanup exist, but no equivalent explicit admin cleanup control was confirmed. | Partial; define safe scope, retention, audit record, and file-reference integrity before exposing a destructive action. |
| Delete wall | Wall moderation/deletion capability already exists in the current app. | Present; verify whether the video’s control is a global clear or per-member deletion before mapping it. |
| Restart chat | No dedicated owner-confirmed restart control was found in the audited active UI. | Missing; avoid exposing a process restart endpoint to ordinary rank permissions. |
| Pin wall / pin members | Existing pin-related functionality needs endpoint-level verification; do not assume the video controls map to existing member or wall pin behavior. | Partial / needs verification. |
| Force reconnect | The member profile now exposes a target-specific reconnect action for online non-owner members, protected by a dedicated `member_reconnect` permission and rank hierarchy checks. The server emits a targeted reconnect request without revoking the member's login session. | Implemented on PR #29 branch; route and client behavior have focused tests. |
| Activate/deactivate site banner | PR #29 adds a separate `site_identity_manage`-protected activation switch for the global login banner. | Implemented on PR #29 branch; not merged. Separate from asset upload and member/rank banners. |
| Create backup | Database JSON and full TAR.GZ backup generation already exist. | Present, but verify which button in the video invokes which backup format. |
| Restore backup | JSON restore remains available. Full TAR.GZ restore is wired through dedicated upload, preview and confirmation endpoints. It validates gzip/USTAR structure, database schema and owner presence, exact parity between referenced public uploads and archived media, and re-hashes staged files before confirmation. Confirmation revalidates data, records an audit entry, and uses the journaled database/uploads swap. The end-to-end fixture also proves existing private-media files are left untouched by public-media restore. | Implemented on PR #29 branch; current head `e8f2e1b243c3e27fa24a970443f3ba16715a8174` passed push and pull-request GitHub Actions with 483 tests and zero failures. Final operational review remains a release gate. Private-media files and transient private messages are intentionally not part of the archive; private-media storage is preserved rather than replaced. |
| Repeat count | No corresponding extension setting was identified in the audited paths. | Missing / requires definition of what is repeated and where. |
| Radio station URL | The site settings page now stores a validated HTTP/HTTPS stream URL, exposes it through public settings, and renders a shared in-chat audio player. Playback is user-initiated only; clearing the URL hides the player and stops the current stream. | Implemented on PR #29 branch; route tests cover safe protocols, malformed URLs, credentials, persistence, clearing, and public exposure. The implementation head `510bb2a70a4590c87bc307f695849387454213da` passed both push and pull-request CI with 486 tests and zero failures. Live browser/device playback verification remains outstanding because stream compatibility depends on the provider's actual media format and CORS/range behavior. |
| Database snapshot list | PR #29 adds a user-facing history with creation date, size, unique ID, download, and explicit delete controls. Snapshots are stored in a separate directory under `/data`, use restrictive file permissions, exclude active sessions and transient private messages, and cap the history at 20 entries, 100 MB per snapshot, and 512 MB total without silently deleting old backups. | Implemented on PR #29 branch; a dedicated rank permission controls every operation, create/delete audit writes are transactional, and delete is staged so it can be rolled back if audit persistence fails. Tests execute in the current PR-head GitHub Actions workflow. |

### Member lifecycle and room creation

| Video control | Current Rimaz finding | Status / implementation notes |
|---|---|---|
| Automatic removal of inactive accounts after N days | Successful registered-member logins now persist `lastLoginAt` transactionally alongside the bounded login audit; registration itself does not count as a later login. Existing accounts without this field still have only their `created` timestamp as a safe baseline. No scheduled retention policy or deletion workflow exists yet. | Partial groundwork only; still missing preview/dry-run, configurable retention, explicit confirmation, audit trail, and owner/protected-account safeguards. |
| Search members by device/name and inspect member table | Member listing and search exist; the exact device/IP columns and privacy rules need comparison against the current endpoint. | Present / partial; do not expose raw IP or device fingerprints without an explicit permission and minimization. |
| Room title and description | Current room create route supports name and description. | Present. |
| Room welcome message | Room create/edit accepts an optional message; on genuine entry it is sent only to the joining member and supports `{name}` substitution. | Implemented on PR #29 branch; not merged. |
| Room entry-like threshold | Admin can set a minimum likes count per room; the membership handler checks it before switching rooms. | Implemented on PR #29 branch; tests authored but not executed. |
| Room password, capacity, microphone count/type | Current route supports room kind, password locking, capacity, and voice microphone count through existing controls/routes. | Present across the room workflow; do not duplicate. |
| Pin room | Room create supports a pinned option, existing rooms can be pinned/unpinned, and pinned rooms sort before unpinned rooms. The action has its own `room_pin` rank permission and server enforcement. | Implemented on PR #29 branch; tests authored but not executed. |
| Enable microphone and room image | Voice-room microphone slots and room image upload/delete are already available. | Present. |
| Room color | Admin room create/edit now supports the existing red/black themes, with server validation and startup migration preserving saved colors. | Implemented on PR #29 branch; tests authored but not executed. |

### Implementation order and safety gates

1. Verify the site identity workflow in the running UI, including the exact in-chat logo placement and the unresolved purpose of the second default-user image.
2. Complete maintenance/backup history only after defining retention and recovery guarantees. Any destructive bulk action must have preview, explicit confirmation, audit entry, and protected-account safeguards.
3. Verify each feature against tests and the running UI before classifying it as complete.

The recording does not clearly identify the exact purpose of the second default-user image, the repeat-count target, or the precise scope of some extension actions. Those remain explicitly unresolved rather than being guessed.

### Current PR #29 implementation progress

- Added `site_identity_manage` as a separate rank permission and placed it in the existing site-management permission group without reordering groups. A dedicated `هوية الموقع` tab is visible only when that permission is enabled.
- Added bounded admin fields for SEO title, description, and keywords. The server-rendered homepage now uses those values for the page title and SEO metadata, with the existing site name/tagline as safe fallbacks.
- Added validated global theme, content, and button colors and applied them to the shared login/chat surfaces through CSS custom properties.
- Added `/api/admin/site-assets/:asset` upload/delete routes for `logo`, `loginBanner`, and `defaultAvatar`, plus a separately permissioned banner activation switch. Uploads use the existing image validation pipeline, transactional persistence with rollback, and unreferenced-file cleanup.
- Extended public settings with the three site asset URLs and banner-enabled state. The login brand mark and wide login hero now consume the configured assets; the default avatar fallback is used by the existing avatar renderer. Connected clients refresh public settings after `site-settings-changed`.
- Added route tests for asset allowlisting, permission denial, MIME rejection, save rollback, deletion cleanup, and public asset settings. The repository test suite passed in GitHub Actions at PR head `dfe889ab94927c7cd0afa3d93674fd323de141fa`; live UI verification remains outstanding.
- These changes are only on the open PR branch. No merge or deployment has occurred.



### Follow-up implementation: configurable likes thresholds

- Added one shared threshold normalizer with safe defaults and a strict range of 0–1,000,000 likes. Invalid persisted values fall back to the documented defaults; invalid admin input is rejected before persistence.
- Added six site-admin settings: profile name/status (default 0), private text chat (default 0), avatar upload (10), room microphone (30), notifications (400), and private media/audio/video calls (500). Zero means no likes requirement.
- Settings save transactionally with the existing site settings and are exposed through the public settings response so client-side hints can match the server.
- Server enforcement covers profile name/status updates, private conversation history/contacts/read operations, private text messages and typing indicators, private media upload, avatar upload, microphone requests, notification sends, and private call offer/answer checks. Existing full-permission bypasses are retained where already present.
- Private chat and profile-edit defaults remain zero, so the new feature does not silently lock out members or change current behavior until the owner sets a threshold.
- Added tests for defaults, bounds, persistence, rollback, and enforcement in each route/socket handler. The repository test suite passed in GitHub Actions at PR head `dfe889ab94927c7cd0afa3d93674fd323de141fa`; this does not replace live UI verification.

### Follow-up implementation: room entry likes threshold

- Added an optional per-room minimum-like count to admin room create/edit; values are restricted to integers from 0 to 1,000,000.
- The room membership handler checks the member's current likes before changing rooms or joining the target room. Members below the threshold receive a join error and remain in their existing room.
- Full permission administrators bypass the threshold; ordinary members and guests must meet it.
- Existing room records are migrated to a safe zero threshold when the field is absent or invalid. The separate microphone likes threshold remains independent.
- Added tests for range validation, non-mutating invalid edits, and join allow/deny behavior. The repository test suite passed in GitHub Actions at PR head `dfe889ab94927c7cd0afa3d93674fd323de141fa`; this does not replace live UI verification.

### Follow-up implementation: pinned rooms

- Added a dedicated `room_pin` rank permission inside the existing room/administration permission group, without reordering the permission groups.
- Admins with `room_create` can create ordinary rooms; the pin-at-creation option appears only when `room_pin` is also granted. The server independently rejects pinned creation without that permission.
- Added permission-protected pin/unpin endpoints with transactional persistence and rollback.
- Public room projections place pinned rooms before unpinned rooms while preserving the original relative order within each group; password hashes remain excluded from the projection.
- Added tests for create-time permission denial, pin/unpin persistence and rollback, and stable pinned-room ordering. The repository test suite passed in GitHub Actions at PR head `dfe889ab94927c7cd0afa3d93674fd323de141fa`; this does not replace live UI verification.

### Follow-up implementation: room color

- Added a red/black theme selector to the admin room creation form and a color choice to room editing, reusing the existing `room_create` and `room_edit` permissions.
- Server-side room updates validate the theme against the supported allowlist before mutating any room fields; invalid values leave the room unchanged.
- Room creation stores a safe default when no supported color is selected.
- Startup migration now preserves valid saved room colors instead of overwriting them on every server start, while assigning safe defaults to older records without a valid theme.
- Added tests for create defaults, supported theme updates, invalid-theme rejection without partial mutation, and persistence rollback. The repository test suite passed in GitHub Actions at PR head `dfe889ab94927c7cd0afa3d93674fd323de141fa`; this does not replace live UI verification.

### Follow-up implementation: daily and room welcome messages

- Added optional per-room welcome text to the room create/edit flow. The room membership handler sends it privately to the joining member on a genuine room entry, supports the `{name}` placeholder, and does not broadcast it to the room.
- Added a daily-message editor under the existing `welcome_manage` permission, with up to 20 entries, individual enable/disable switches, and a configurable interval from 1 to 1440 minutes.
- Added a server-side scheduler that rotates enabled daily messages into the public room, persists each message before broadcasting, retries after a failed publish, and does not send when no daily entries are enabled.
- The daily interval is preserved when the separate site-settings form is saved; the daily-message and welcome-message data are committed together with rollback on persistence failure.
- Added route and scheduler tests for validation, interval timing, rotation, disabled entries, publish failure, and persistence rollback. These tests are authored but have not been executed in this environment.


### Follow-up implementation: managed database snapshot history

- Added a dedicated snapshot store under `/data/database-snapshots`; it does not mix snapshots with uploads or the live database file.
- Added a bounded history (20 entries by default). Reaching the limit rejects new snapshots and asks the administrator to delete one explicitly; no automatic retention purge can silently remove a recovery point.
- Each snapshot is written to a private temporary file, fsynced, JSON-validated, then atomically renamed into place. Files use mode `0600` and the directory uses mode `0700`. The store rejects snapshots larger than 100 MB or histories that would exceed 512 MB total.
- Snapshots contain the database state but intentionally clear active sessions and transient private messages. They are database-only JSON snapshots; they do not claim to include the uploads directory. They may contain password hashes and member data, so access and downloaded copies must be protected.
- Added list, create, download, and delete endpoints. A dedicated `backup_manage` rank permission is enforced by every endpoint and is exposed in the existing rank-permission editor without reordering existing groups or tabs.
- Snapshot creation rolls back the new file and audit mutation if persistence fails. Deletion is staged first and restored if the audit save fails; only after the audit commit is the staged file permanently removed.
- Added store tests for safe file permissions, sensitive transient-state exclusion, count bounds, invalid IDs, symlink rejection, and staged-delete rollback; route tests cover authorization and create/delete persistence rollback. The repository test suite passed in GitHub Actions at PR head `dfe889ab94927c7cd0afa3d93674fd323de141fa`; this does not replace live UI verification.
- The TAR.GZ extractor validates USTAR headers/checksums, rejects traversal, links, duplicate/unsupported entries, and enforces compressed, expanded, per-entry, and file-count limits. Failed extraction removes its private staging tree. The dedicated full-restore route now connects this extractor to owner/site-admin upload, preview and confirmation; it validates the database and owner, checks exact parity of referenced public media, and verifies a SHA-256 manifest again at confirmation. A real TAR.GZ fixture exercises the route through the filesystem swap on temporary directories. The existing JSON restore path remains available separately.

### Follow-up: durable full-restore crash journal

- The filesystem swap helper now writes a private, fsynced journal in the persistent data directory before moving either live path. The journal records the exact staged/live/recovery paths and whether the previous database/uploads existed.
- The startup path checks this journal after resolving the persistent data directory and before reading the live database. An interrupted transaction is rolled back from retained recovery copies; a committed marker is cleaned up without deleting recovery copies.
- Recovery validates the journal version, phase allowlist, expected live database/uploads paths, path containment, and non-symlink directory ancestry. Invalid journals fail startup closed rather than guessing or modifying live files.
- Added restart-recovery tests for interruption after upload installation, interruption after both database and uploads installation, committed-journal cleanup, malformed journals, and symlinked journal files.
- The archive upload, database inspection, media-reference parity checks, preview token/manifest verification, explicit confirmation route, and isolated end-to-end TAR.GZ fixture are implemented. The archive excludes private-media storage and private messages by design. Restore replaces the database and public uploads only; the existing `/data/private-media` directory is not swapped or deleted, and the end-to-end test verifies that behavior. Recovery copies are retained after commit. Current PR-head CI passed, but production release still requires operational review.


### Follow-up implementation: selected-member reconnect

- Added a dedicated `member_reconnect` rank permission in the existing members/administration permission group, preserving the existing group and tab order.
- The profile action appears only for online, non-owner targets when the permission is enabled.
- The server verifies the target and hierarchy, then sends a targeted reconnect request to each active socket for that member. The client closes and reconnects its current Socket.IO connection and rejoins the same room with the existing session.
- The action does not revoke the member's login session or alter account data. Offline targets receive a conflict response instead of a false success.
- Added route tests for permission denial, owner protection, offline targets, active socket request, and session preservation. CI at the current branch head is pending.

### Follow-up implementation: member password reset

- Added a separate `member_password_reset` rank permission in the existing members/administration group, without reordering permission groups or tabs.
- The member profile shows a password input only for registered non-owner accounts when the permission is enabled.
- The server accepts 8–72 UTF-8 bytes, hashes with bcrypt cost 12, and persists the new hash plus a monotonic `passwordChangedAt` version in one transaction.
- All current sessions are removed transactionally and their active sockets are disconnected only after the durable save. A failed save restores the old hash, credential version, and session records.
- Normal and privileged login compare against a captured hash/version and reject if either changes during bcrypt verification. New sessions carry the verified credential version; the shared session resolver rejects stale sessions even if a login/password-reset race occurs.
- Passwords are never returned or included in the admin audit projection. The owner account cannot be reset through this member action.
- Added tests for permission/owner protection, input bounds, hashing, session revocation, rollback, and credential-version binding. CI at the current branch head is pending.

### Follow-up implementation: member account lock/unlock

- Added the independent `member_account_lock` rank permission in the existing members/administration permission group without moving or reordering existing groups or tabs.
- The active member profile shows one appropriate action (lock or unlock) for registered members only; guests and the protected owner do not get the control. The member list also labels locked accounts.
- Locking is committed transactionally with removal of all current registered-member session records. Only after the durable save succeeds are active sockets notified and disconnected. A failed save restores the previous account flag and all session records and sends no disconnect.
- Both normal and privileged login reject locked accounts after credential verification. The shared HTTP session resolver also rejects any stale session for a locked account.
- Unlocking only restores eligibility for a future login; it does not silently recreate a session.
- Added tests for permission denial, owner protection, durable rollback, socket revocation, and normal/privileged login blocking. CI is being rerun against the latest branch head before this is marked verified.

### Final restore-flow verification notes

- The extractor now fsyncs the extracted database/uploads directories after fsyncing file contents, before staged paths can be promoted.
- Full archive generation now refuses to create a TAR.GZ backup if its database JSON exceeds the same 20MB limit accepted by restore; the UI also states the 512MB compressed archive and 1GB expanded archive limits.
- Successful restore through either the JSON or TAR.GZ path invalidates previews created by the other restore path. JSON confirmation rechecks its preview token again inside the serialized persistence transaction, preventing a queued stale JSON confirmation from undoing a newer full restore.
- Pending TAR.GZ previews expire and their private staging trees are cleaned automatically. Uploaded archive paths are constrained to the private restore staging directory.
- On commit, the previous database and uploads directory are retained as recovery copies. The real-archive end-to-end test confirms the old database and old uploads remain recoverable after the swap.
- Latest verified PR head at this audit update: `1fcf5be75e206385dd6b7347c7a121747edef156`; both CI events completed successfully (472 tests, 0 failures). PR #29 remains open and mergeable; no merge or live deployment has been performed.


### Video member-tools verification

- Latest code head with all three member actions: `8a5d67030a780d5766ad30e1b6df204b1460d298`.
- Push and pull-request GitHub Actions checks both completed successfully on that head.
- Automated suite: 483 tests passed, 0 failed. This includes account lock/unlock, secure password reset with credential-version checks, and selected-member reconnect.
- These changes remain on PR #29; they have not been merged or deployed.

## Follow-up safety review — inactive-account and private-file cleanup

This review follows the account lifecycle and protected private-media paths in the current branch. It intentionally does not add a destructive endpoint until the full ownership and retention rules are explicit.

### Verified account activity signal

- Successful registered-member login records `users[name].lastLoginAt` in the same persistence operation as the bounded login-history entry. If persistence fails, both the previous login-history value and the previous `lastLoginAt` value are restored.
- Registration creates `users[name].created`, but registration is not recorded as a successful login and does not create `lastLoginAt`.
- Therefore, an old `created` timestamp is not sufficient evidence that an account became inactive. Accounts with missing, invalid, or future `lastLoginAt` must be excluded from any inactive-account deletion preview.
- Any future policy must be an explicit owner-only preview followed by a separate confirmation. It must protect the owner and higher-ranked accounts, use a clearly displayed retention threshold, and re-check candidates inside the write transaction immediately before deletion.

### Account data relationships that deletion must account for

The persisted database shape includes more than `users` and `profiles`. The account lifecycle touches or may be referenced by:

- Account identity and authorization: `users`, `profiles`, `accountPermissions`, `memberNumbers`, `sessions`, `rankAudit`, and `loginHistory`.
- User-facing state: `messages`, `wall`, `wallLikes`, `wallComments`, `wallReadAt`, `notifications`, `ignored`, and `subscriptions`.
- Moderation and room state: `roomBans`, `roomMutes`, `roomKicks`, `globalBans`, and `globalIpBans`.
- Operational history: `adminAuditLogs` and other audit records should not be blindly erased as part of account deletion; actor/target references need a documented retention/anonymization policy.

A future deletion transaction must define, field by field, whether related data is retained, anonymized, or removed. It must also clean up public uploads only after checking every remaining database reference, and must be rollback-safe if persistence fails. The existing profile/avatar deletion helper is not by itself a complete account-deletion workflow.

### Private files and private conversations

- Private conversation messages are transient runtime state and are deliberately excluded from database snapshots.
- On server startup, the application clears stale private-message history, removes private-message notifications, and purges files in the protected private-media directory. This is an existing lifecycle rule, not a missing admin bulk-delete action.
- During normal operation, a private-media file is removed only after its message reference is removed and the shared reference-check confirms that no retained database branch still points to it.
- The private conversation “hide/end” route removes the selected pair's transient messages and then invokes the unreferenced-file cleanup. It does not imply that an admin can safely erase every private file while conversations are active.
- A separate admin control must not bypass the reference checks or purge active conversations. If the legacy video intends an immediate “clear private files” command, its exact scope and confirmation text still need to be verified before implementing it.

### Current disposition

| Item | Verified state | Safe next step |
|---|---|---|
| Delete inactive registered accounts after N days | Activity timestamp exists; no deletion policy or route exists. Missing `lastLoginAt` is not a deletion candidate. | Implement an owner-only dry-run preview first; keep deletion disabled until the relationship policy and retention period are confirmed. |
| Delete private files | Protected storage, per-reference cleanup, and startup purge already exist. No global admin purge control was found. | Do not add a global purge. Verify whether the requested legacy control means orphan-only cleanup or an explicit reset of transient private conversations. |
