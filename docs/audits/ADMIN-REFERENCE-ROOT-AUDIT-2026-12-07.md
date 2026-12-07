# First code-to-reference findings — 2026-12-07

This is the first source-level audit on `feature/admin-reference-root-audit`. It compares the exact supplied video and the user's explicit table definitions with the current main source. It is a diagnostic report, not a claim that the sections are already fixed.

## Confirmed structural mismatches

### 1. The navigation model is not the legacy navigation model
`openAdmin()` in `index.html` currently exposes a long mixed list: سجل العمليات، الحالات، الأعضاء، الوهمي الناطق، الحظر، الصلاحيات، فلتر، الغرف، الاختصارات، الاشتراكات، الرسائل، إدارة الموقع، إضافات، الرئيسية، اللايكات، نقل زائر أو عضو، الإعلانات، إدارة البوتات، الحملات الإعلانية، مركز التحكم، رسائل الترحيب، بنرات الدردشة، أدوات الأعضاء، الحائط، الإحصائيات، صحة الخادم، والنسخ المحفوظة.
The reference has a compact 14-entry sidebar. Some current features are useful and must be preserved, but they should be organized under the reference's parent sections rather than left as unrelated top-level buttons. This requires a deliberate navigation map, not deleting functionality.

### 2. «السجل» is not implemented as the requested table
The current `audit` tab renders admin operation audit cards using `adminAuditRows()` with actor, timestamp, method, path, response status and optional details. A separate login-history card is rendered beside it.
The login-history renderer `loginHistoryRows()` also uses cards, and current records contain name, type, mode, IP (anonymized), user-agent and timestamp. They do not contain a decoration snapshot. Neither renderer produces the reference columns requested by the user: الحالة، العضو، الزخرفة، IP.
The login recorder is `lib/auth/login-audit-recorder.js`; it currently stores no decoration snapshot. Any future change must define the event vocabulary and snapshot policy explicitly, and must preserve the existing IP anonymization/privacy rules.

### 3. «الحالات» currently means a member-profile status editor
The current `statuses` tab in `adminTab()` renders a form with member selector, status textarea and save button. It is not a history/events table with الحالة، العضو، العضو الثاني، الغرفة، IP as the user described.
There is no `statusHistory` or `memberHistory` data collection found in the repository search. Do not repurpose member profile status or fabricate rows. A separate event schema/recorder and its retention/privacy rules must be designed if this table represents historical actions.

### 4. «الأعضاء» currently is not the reference members table
`adminUsers(d)` currently renders a likes grant/reset form and account search using `adminUserRows()`. It does not render a table with العضو، الزخرفة، IP. The admin data projection includes profile and account metadata, but it does not expose IP in this list. IP lookup is a separate permission-gated member tool (`member_ip`), so any table IP column must respect that authorization and must not expose raw IP to staff without the relevant permission.

### 5. Site assets and add-on tools are distributed across multiple current tabs
The site tab includes site settings and some site identity assets (logo, login banner, default avatar). The room default image slot seen in the legacy reference is not represented in the current site asset form shown by `siteidentity`/the site section.
The current «إضافات» section combines maintenance navigation, smiley management, rank artwork/member decorations, and gift tools. There are also separate roles/gifts/chat-banner tabs. This distribution does not yet match the user's requested single reference workflow for site management and its smileys/rank artwork/logo controls. Do not move controls blindly until their permissions and asset routes are mapped.

## Confirmed video details from direct frame review
- Around 40s the legacy menu is visible with the exact sequence recorded in the master plan.
- Around 44s the virtual-account form and its table are visible.
- Around 48s the rank permission editor shows many separate checkboxes and numeric fields; numeric units remain unproven.
- Around 52s the room table includes room, owner and settings; settings include image change/delete.
- Around 56s the messages section shows message title/text, actions to add welcome and daily messages, and a table with category/title/message.
- Around 60s site settings show site description, keywords, a programmer-only JavaScript field, colors, message intervals/like thresholds and guest/registration toggles.
- Around 64s site asset upload controls show logo, login banner and default user image (a further image slot continues below).
- Around 68–72s the recording shows grids of rank/decorative icons and numbered smileys with per-item delete controls and an add button.
- These observations are source-derived. Any unclear lower-page field or hidden behavior remains unresolved.

## Next implementation decision
The first root-level feature gap is the three distinct reference tables: `السجل`, `الحالات`, and `الأعضاء`. Before implementing, trace the exact available event sources and identify which routes currently create relevant records. Then design one normalized event model (or separate event collections only if semantics require it), with explicit event types, actor/target/room, decoration snapshot, privacy-safe IP handling, retention limits, and server-enforced view/clear permissions. Keep member profile status editing as a separate operation; do not overwrite it with the history table.


## Authentication-event trace (deeper source inspection)

- `lib/auth/entry-routes.js` calls `recordLoginEvent` only after a successful registration, successful normal login, successful privileged login, or guest entry. It does not record rejected password attempts in the persistent history.
- Failed password attempts call `loginAttemptLimiter.recordFailure(req.loginAttemptKey)`. The limiter is a separate in-memory rate limiter (`lib/login-attempt-limiter.js`), not a persistent event log. Thus the reference sample «محاولة تخمين رقم سري» has no corresponding durable record in the current login history path.
- `lib/auth/login-audit-recorder.js` stores successful-event fields: id, timestamp, account name, account type, mode, anonymized IP, and user-agent. It does not store a decoration/display-name snapshot.
- `server.js`'s `requireAdmin` middleware records successful admin write requests to `db.adminAuditLogs` (actor, time, method, path, status, target/action/details). It is a distinct admin-operation audit stream, not a member activity/status table.
- There is no generic persistent `statusHistory` or `memberHistory` collection in the current source search. The separate history model therefore needs a deliberate design, bounded retention, IP anonymization, and permission gates. Never store submitted passwords or credential hashes in any event record.

## Implementation boundary from this trace

The current code provides two legitimate sources that must remain semantically separate:
1. Successful authentication/registration/guest-entry events (`loginHistory`).
2. Successful administrative write events (`adminAuditLogs`).

The reference's failed-password event needs a new safe recording path, while the requested «الحالات» stream needs its own defined event catalogue (actor/member, second member, room, IP and event label). Do not simply relabel `adminAuditLogs` or member profile status changes as «الحالات».


## First implementation slice — login audit table

Implemented on `feature/admin-reference-root-audit`:
- The reference login-history view is now a real four-column table: status, member, decoration snapshot, privacy-reduced IP.
- Successful member login events snapshot `profiles[name].customDecorationName` at event time; later decoration changes do not rewrite historical rows.
- Failed normal and privileged password checks create a bounded persistent `failed_password` event. Only attempted account name/type, timestamp, anonymized IP, and bounded user-agent are stored; passwords and credential hashes are never stored.
- The existing rate limiter remains authoritative. Failure to write the audit event is logged but does not change the authentication response or bypass throttling.
- Login-history view permission accepts owner, `audit_view`, or legacy `site_admin`; clearing requires owner, `audit_clear`, or legacy `site_admin`. Server checks remain authoritative.
- Root and public HTML entry files are kept identical. Admin operation logs remain a separate card and are not mislabeled as member login history.
- Regression tests cover decoration snapshots, failed-password records, rollback on persistence failure, and delegated audit permissions.

This first slice does not yet implement the reference «الحالات» activity table or the «الأعضاء» directory table. Those require separate event semantics and permission-safe source projections.


## Second implementation slice — reference «الحالات» table

- The «الحالات» tab now reads the existing successful administrative operation audit stream, not the member profile status editor.
- The existing stream now stores explicit reference fields: event label, acting member, affected/second member, room name, and privacy-reduced IP.
- Event labels are derived from the server route and allow-listed member action names (room create/edit/delete/lock/image/pin, member moderation/actions, membership assignment/cancel, public message deletion, filter changes). Unrecognized routes retain a bounded method/path label rather than an invented description.
- Room and message context is snapshotted before destructive operations; the committed room name is preferred for edits, while the pre-delete snapshot is retained for deletions.
- The table is exposed only to `audit_view`; second member, room, and IP fields require `audit_details_view`. IP is anonymized before persistence.
- `adminAuditLogs` remains the single bounded persistent stream; no duplicate activity collection was added. Legacy rows without the new fields remain readable and show placeholders where historical data never existed.
- The old member profile status editor was moved under the «الأعضاء» section and remains protected by `member_status_manage`.

The reference event examples were checked against the supplied video around 42s: room edit/create/delete, membership confirmation, wall post deletion, likes update, and public message clearing.


## Third implementation slice — reference «الأعضاء» table

- Replaced member cards with a table containing member, decoration, IP, and permission-filtered actions.
- Decoration is read from the member's current profile decoration assignment.
- Live full IP is included only when the viewer has `member_ip`, only for visible connected sessions, and never for the site owner or a higher-rank target.
- A previously successful login IP can be shown in anonymized form only with `audit_details_view`; failed-login IPs are not used as member last-login addresses.
- The member directory IP disclosure rule is extracted into `lib/admin/member-directory-policy.js` and covered by unit tests.
- The member profile status editor remains available under «الأعضاء» for `member_status_manage`; it no longer occupies the reference «الحالات» tab.
- The legacy mobile drawer selector now explicitly excludes `.overlay.admin`, so the admin workspace keeps its full-screen geometry. The grid sidebar track is 38% capped at 240px, matching the supplied phone reference.

No raw IP is persisted by the new member directory. Live IP is projected only to a viewer with the existing explicit `member_ip` permission.


## Remaining reference comparison — ban, permissions and site grouping

### «الحظر» (video ~46s)
Observed in the supplied reference:
- VPN-block control (shown as not enabled in the captured state).
- Browser allow-list/toggles.
- Operating-system allow-list/toggles.
- Add a device/IP rule.
- A table with member, device identifier, IP, reason and expiry.

Current code comparison:
- It currently has global name/IP bans and per-room kick/ban/mute/unban controls.
- It does not contain VPN detection, browser allow-list, OS allow-list, device-ID ban records, or the reference device/IP/reason/expiry table.
- These are not safe to simulate with UI-only switches. VPN detection needs a real IP-intelligence source; browser/OS checks require a documented user-agent policy and must be treated as spoofable; device blocking should use an explicit random app-issued device token rather than invasive fingerprinting.

### «الصلاحيات» (video ~50s)
- Current code has a seven-rank permission catalog and a per-rank checkbox editor, with per-account overrides.
- The rank-art library and rank assignment editor currently live in a separate «الرتب»/roles view.
- The reference shows rank shapes as part of the permission workflow. The current UI therefore needs a visual rank selector tied to the existing rank IDs before permission changes are made.

### «إدارة الموقع» (video ~58–76s)
The reference groups site identity, site settings, rank artwork, gift icons, and numbered smileys under one management area. Current code separates site identity/settings, rank artwork/roles, and smiley/gift tools into separate admin tabs. The next UI refactor should group them under «إدارة الموقع» without changing their existing storage APIs or permission boundaries.

These are confirmed code gaps, not yet implemented in this checkpoint.


## Fourth implementation slice — rank visual selector and site workspace

- The rank permission API now returns a safe seven-rank visual metadata list (rank ID, display name, icon, level and public art URL).
- The «الصلاحيات» editor now presents a visual grid of the seven existing rank shapes; selecting a shape loads that rank's existing checkbox permissions. The rank IDs, permission schema, and account-specific overrides remain unchanged.
- Added the missing `audit_details_view` permission to the rank permission group so it can be delegated explicitly.
- The sidebar now groups site identity, site settings, rank artwork and smileys/gifts under one «إدارة الموقع» workspace with internal section links. The original granular permission checks and APIs remain in place; duplicate sub-pages are hidden from the main sidebar.
- Users who only have one site sub-permission are routed to the first section they are actually allowed to manage; the workspace does not grant new server permissions.

The «الحظر» page remains an identified gap: browser/OS allow-lists, device-ID rules and VPN detection are not yet implemented. No fake VPN switch has been added.


## Fifth implementation slice — subscription and message tables

- «الاشتراكات» now renders a wide data table with subscription, member, decoration, latest grant duration, remaining days, status, and the existing cancel action.
- The server projects decoration from the member profile and computes duration from the latest grant history entry (not total account lifetime), plus remaining days from the current expiry.
- «الرسائل» now renders a searchable table with member, room, message text/media marker, timestamp, and the existing delete action.
- Both tables use the existing admin route permissions and preserve horizontal scrolling for full detail columns.
- The «إضافات» sidebar entry remains separate from «إدارة الموقع». Smileys and gift icons are grouped under the site workspace; maintenance/backup controls remain under Add-ons. This avoids hiding the reference Add-ons button while grouping site assets as requested.


## Sixth implementation slice — room management table

- «الغرف» now keeps its existing create-room form and displays current rooms in a searchable table.
- The table shows room, owner, type/voice mic count, online/capacity, required likes, lock/pin state, and the existing edit/image/lock/pin/delete actions.
- Each action is rendered only when its dedicated permission is present; server route checks remain authoritative.
- Room details stay horizontally scrollable on mobile rather than compressing action columns.


## Seventh implementation slice — shortcut and smiley catalog integrity

The admin browser already rejected duplicate shortcut titles in its editor, but the `/api/admin/chat-tools` route did not enforce uniqueness. The server now rejects duplicate shortcut titles after whitespace/case normalization, duplicate non-empty smiley shortcuts after Arabic/Persian digit normalization, and duplicate IDs within each catalog. These checks run before the persistence transaction mutates either catalog. Added route tests assert the relevant 409/400 responses and that the previous catalog references remain intact.

The dedicated `/api/admin/chat-filter` route already has regression coverage for bounded lists, normalization, permission revocation while queued for persistence, and rollback on save failure. The filter UI and runtime matching semantics remain under review; this does not mark the full filter section complete.

CI has not yet reported a run for the latest shortcut-validation commits. No merge or production deployment has been performed.


## Eighth implementation slice — strict filter phrase validation

The filter endpoint previously converted non-array fields to empty arrays, coerced non-string entries into text, and silently truncated phrases to 60 UTF-16 code units. This could turn malformed submissions into unintended configuration replacement or change the phrase the administrator entered. The route now rejects malformed list fields, non-string items, and overlong phrases before acquiring the persistence transaction. The editor no longer truncates phrases locally; it reports the length violation and leaves the entered text intact. Regression tests assert 400 responses, no persistence call, and preservation of the original configuration. Root and public HTML entry files were rechecked byte-identical after the UI change.

This is input-contract hardening only. The actual filtering and monitoring semantics in `lib/chat/message-policy.js` remain unchanged and separately covered by their existing policy tests.
