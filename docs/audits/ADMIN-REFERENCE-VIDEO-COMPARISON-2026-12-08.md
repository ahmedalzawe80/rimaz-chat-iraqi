# Admin reference video audit — 2026-12-08

## Source and review method

- Source supplied in this conversation: `SVID_20261206_143509_1.mp4`.
- Runtime: approximately 117.7 seconds.
- Reviewed the admin-panel sequence from the opening navigation view through the visible section screens. Timestamps below refer to the supplied video.
- The reference is treated as evidence for visible labels and screen structure only. Where a control's effect is not demonstrated or its unit is not clear, this audit records it as unresolved instead of inventing behavior.

## Reference navigation — confirmed

The left navigation visible around 00:38–00:40 is:

1. السجل
2. الحالات
3. الأعضاء
4. الوهمي الناطق
5. الحظر
6. الصلاحيات
7. فلتر
8. الغرف
9. الاختصارات
10. الاشتراكات
11. الرسائل
12. إدارة الموقع
13. إضافات
14. خروج

The main content is on the right. The left navigation remains a distinct vertical column. The reference is a full-width admin surface, not a centered half-width modal. The recording opens «السجل» around 00:41 and «الحالات» around 00:42; both table pages are visible.

## Section-by-section evidence and comparison

The supplied video does not show a separate «الإحصائيات» item in the first-level navigation; it must not be treated as a confirmed reference section.
Frame-by-frame correction: frame 00:42 does open «الحالات» and shows its operation table. The «الأعضاء» page is the one whose content area is blank in the next captured frame.


| Reference section | What is visible in the video | Current Rimaz implementation on this branch | Result |
|---|---|---|---|
| السجل | Search, «التالي», and a four-column table: الحالة، العضو، الزخرفة، الآي بي (00:41) | Login history now renders these columns, searches and paginates; new rows snapshot decoration and exact client IP | Matched visible table structure; data semantics and retention still need verification |
| الحالات | The page is open around 00:42; search/«التالي» and a table with الحالة، العضو، العضو الثاني، الغرفة (and a partially clipped IP column) are visible | Rimaz maps this to the admin operation/audit log with matching core fields and pagination; audit actor/time and detail visibility remain permission-gated | Core table mapping confirmed; compare exact event coverage and remaining columns |
| الأعضاء | The item is selected around 00:43, but the content area is blank in the captured frame; no controls or table are readable | Rimaz has a users page and separate member tools | Reference behavior not evidenced in this recording; do not infer auto-delete, device search or retention semantics from the blank frame |
| الوهمي الناطق | Form for bot/virtual name, state, image, room, color/country fields and a saved-account table (00:44) | Separate manual virtual-account CRUD, image replacement, room/rank/status/country/color; explicitly separate from command bots and human sessions | Present in core behavior; compare exact field layout in visual pass |
| الحظر | VPN control marked «غير مثبت»; allow-all and individual browser checkboxes; allow-all and individual OS checkboxes; add-device/IP/country input and a table with member/device/IP/reason/expiry fields (00:46) | Current moderation handles room/global kick, ban and mute. A separate server-enforced browser/OS allowlist now applies at registration, member login, privileged login, and guest entry using User-Agent classification (which can be spoofed and is not a security identity signal). VPN detection remains unavailable, as the reference itself displays «غير مثبت». The device/country/IP restriction registry and its expiry/reason semantics are not implemented; do not equate the existing global account/IP ban with this separate reference table | Missing |
| الصلاحيات | Rank selector, rank order/name/icon fields, many per-action toggles and numeric fields. Visible examples include ban/announcement/gift/fixed-room values (00:48–00:50) | Granular boolean permission catalog and per-account overrides exist. The seven built-in ranks are fixed; current editor does not expose legacy rank order/name/icon editing or per-rank numeric quotas | Partial / important mismatch |
| فلتر | Filter navigation entry | Separate allow, block and monitor lists; monitored matches are logged without storing message text; monitor log can be cleared | Present, but «حذف الفلتر» in the maintenance screen is not the same as clearing the monitor log |
| الغرف | Room list/table, settings and image change/delete controls (00:52) | Room create/edit/delete, public/private/voice type, capacity, mic count, welcome text, image, lock and pin actions | Present |
| الاختصارات | Shortcuts navigation entry | Dedicated shortcut editor and save/delete actions | Present |
| الاشتراكات | Table with member, decoration, duration and remaining-days columns (00:54) | Manual subscription plans, assign/renew/cancel and member subscription data; no online payment gateway | Present in core behavior; exact reference columns need visual alignment |
| الرسائل | Title and message fields; separate add-to-welcome and add-to-daily actions; saved message list (00:56) | Welcome and daily messages existed in a separate tab, while the Messages tab showed deletable recent chat messages | Navigation mismatch fixed in this branch: the reference «الرسائل» entry now combines welcome/daily messages and, when permitted, the existing recent-message deletion list |
| إدارة الموقع | Site name/domain/SEO fields, JavaScript text area, theme/content/button colors, message/wall thresholds, guest settings and image uploads (00:58–01:04) | Site settings, radio URL, registration/guest switches, asset management and all nine like-threshold controls exist | Present in core behavior; arbitrary JavaScript execution is intentionally not added |
| إضافات | Site logo/banner/default user/room image controls, rank/member artwork, gift icons and smileys (01:02–01:16) | Site identity uploads, room image management, rank artwork, member decoration, gift catalog and smileys exist in their current permission-separated areas | Present, grouped differently |
| أدوات الصيانة داخل إضافات | Login-history clear, status-log clear, filter clear, name-detection-log clear, private-file deletion, wall deletion, chat restart, wall/member pin, reconnect, banner, backup create/restore, repeat count, radio URL and database rows (01:18–01:20) | Some safe controls exist across the site/add-ons/member/backup areas; see detailed matrix below | Partial |

## Follow-up — member status history data model (2026-12-09)

The current implementation stores only the latest profile status and its last administrative update metadata (`profiles[name].status`, `statusUpdatedAt`, and `statusUpdatedBy`). The administrative status endpoint persists that snapshot transactionally and emits `profile-changed`, but it does not append a historical status event. Guest entry can also set the current status to `(غير مسجل)`; that is a profile-state transition, not a history record. The existing `adminAuditLogs` collection is a separate administrative-operation dataset, and its clear endpoint intentionally retains a marker for the clear operation. It must not be reused or relabelled as member status history.

Accordingly, «حذف سجل الحالات» remains missing. A faithful implementation requires a dedicated, bounded status-history collection and explicit decisions about which transitions are recorded (admin edits only versus guest-entry/system transitions too), visible columns, retention/maximum size, viewer permissions, and whether clearing leaves a durable clear marker. Those details are not established by the currently inspected reference material; do not infer them or silently broaden the feature.

## Reference site-setting values visible in this recording

These are the values displayed in the reference's current configuration, not proof that they are universal defaults:

| Feature | Visible value |
|---|---:|
| Change name and status | 100 |
| Change profile picture | 10 |
| Raise room microphone | 5000 |
| Private text conversations | 2000 |
| Notifications | 7000 |
| Send private photos/videos | 90000 |
| Send room messages | 8 |
| Create wall posts | 10 |
| Upload wall media | 500 |

Rimaz already has server-enforced settings for all nine corresponding threshold keys. Its current fallback defaults are different: profile 0, privateChat 0, avatar 10, roomMic 30, notice 400, privateMedia 500, roomMessage 8, wallPost 10, wallMedia 500. Do not silently replace these defaults with the reference's displayed configuration; changing defaults can change access for existing/future members. The owner can already configure the values in إدارة الموقع.

## Maintenance-control comparison

| Visible reference control | Current Rimaz state |
|---|---|
| حذف سجل الدخول | Present as a separately permission-checked maintenance action; the «السجل» page itself now follows the reference table/search/pagination layout |
| حذف سجل الحالات | Missing. The current data model and routes do not expose a distinct member-status history store or clear action. `audit_clear` clears the administrative operation log, which is a different dataset and must not be presented as status-history cleanup |
| حذف الفلتر | Implemented on this branch: disables the filter and clears allowed/blocked/monitored lists while preserving the monitor audit log; permission-checked, transactional, and rollback-safe |
| كشف النكات (إجراء بطاقة العضو) | The reference shows the member-card action but does not open it. PR37 now adds a separate `member_nicknames_view` capability and a click-through panel derived from successful login events that share a random browser-scoped UUID. The raw UUID is never stored; only its SHA-256 hash is retained. The result lists accounts that used the same browser profile, not proof of one physical device or person. Higher-ranked and owner accounts remain protected; hidden/ghost sessions are withheld from ordinary staff. | Implemented with an explicit browser-scoped limitation; undocumented legacy fingerprint/source fields are not claimed |
| مسح سجل كشف الأسماء (إجراء الصيانة) | Missing; the target records, deletion scope, retention rules, and audit behavior are not demonstrated clearly enough to implement safely |
| حذف ملفات الخاص | Not implemented; global private-media purge remains deliberately deferred |
| حذف الحائط | Present: wall clear/delete-user actions with owner-post protection |
| إعادة تشغيل الدردشة | Not implemented; production process restart/redeploy is deliberately not exposed as an in-chat admin button |
| تثبيت الحائط | Not implemented; no wall-post pin model/action found |
| تثبيت العضويات | Not implemented; not the same as the existing room-pin feature |
| إعادة الاتصال | Unmapped: the existing member-specific reconnect action is not equivalent to the maintenance-panel reconnect control, whose global scope/behavior is not established |
| إضافة بنر | Present through chat/rank banner management; exact reference target should be confirmed before changing its scope |
| إنشاء نسخة احتياطية | Present through managed database snapshots, downloadable database JSON, and full TAR.GZ archive backup. The download controls are now exposed in the site-admin backup panel |
| استعادة آخر نسخة احتياطية | Partial: site-admins can now access database JSON and full TAR.GZ upload, preview, validation, and explicit-confirmation restore controls. Managed snapshots remain separately listed/downloadable/deletable; there is still no one-click restore-last-managed-snapshot action |
| عدد مرات التكرار | A configurable admin control exists (1–20) for identical public-room messages within five seconds. It is additionally constrained by a separate seven-message room-wide cap in that window. Private-message repetition remains a separate fixed threshold of three. The server enforces these limits; exact legacy scope is not proven. The maintenance field remains disabled until the saved value is fetched successfully, preventing a failed read from being mistaken for the default value |
| رابط الإذاعة الراديو | Present as a validated site-setting URL and rendered as an in-chat player; the reference places the quick URL field in maintenance, while Rimaz currently links to the site-settings editor |
| قواعد البيانات | Present as managed snapshot records with ID/date/status and create/download/delete operations |

## Permission-editor mismatch

The reference rank editor visibly contains checkboxes and numeric inputs. The rank metadata gap is now partly closed: the seven existing rank definitions expose owner-only name, order and icon editing; the saved order also drives the server's higher-rank protection comparison, so the visible order and authorization hierarchy cannot silently diverge. The editor still uses fixed built-in rank IDs; it does not add/delete arbitrary rank types. Rimaz retains its granular boolean permission catalog, including room, moderation, messages, gifts, subscriptions, profile, member, wall, banner and backup capabilities.

The numeric per-rank quotas remain unimplemented. Visible examples include «الطرد», «الإعلانات», «أقصى حد للغرف الثابتة» and «الهدايا» with values such as 1000, but the video does not establish each unit, reset period, maximum scope or enforcement behavior. Do not map them to guessed meanings (duration, count, daily quota, simultaneous-object maximum, or another unit). Establish each quota's exact semantics and server enforcement before adding schema fields.

## Unresolved controls — do not guess

1. VPN: the reference itself displays «غير مثبت». A browser cannot reliably prove VPN use; a real server-side detection source and false-positive policy would be needed before implementing a blocking switch.
2. Browser and OS allowlists: identify the exact supported browser/OS values and decide how unknown or spoofed user-agent strings behave. Enforcement must be server-side; hiding a UI alone is not sufficient.
3. Device/IP/country table: the video shows these columns/inputs but does not prove whether rows are bans, allowlist entries, device registrations, or temporary restrictions. Do not implement until the operation and expiry semantics are confirmed.
4. «كشف النكات»: comparable sites describe account/device membership counts. PR37 implements a privacy-limited browser-profile correlation using a random localStorage UUID, hashed on the server. It does not fingerprint hardware, use IP/User-Agent as identity, or prove accounts belong to one person. The separate maintenance action «مسح سجل كشف النكات» remains unimplemented because no distinct event-log schema was demonstrated.
5. «تثبيت الحائط» and «تثبيت العضويات»: do not reuse `room_pin`; room pinning is a different feature.
6. «عدد مرات التكرار»: the current admin setting controls repeated public-room messages only; private messages keep a separate fixed threshold. The reference's exact trigger and public/private scope are not demonstrated, so do not claim full behavioral parity.
7. «حذف ملفات الخاص» and «إعادة تشغيل الدردشة»: remain deferred because they are destructive or operationally disruptive and need explicit policy/approval.

## Changes made in this branch

- Admin panel is now fixed to the full viewport width rather than inheriting the ordinary overlay's 66% width.
- Section content enters from left to right, with a reduced-motion fallback.
- The first-level «السجل» item opens the login history table shown around 00:41. The «الحالات» item opens the admin operation/audit history shown around 00:42; the member-profile status editor is available both inline under «أدوات أخرى» and in Member Tools. Duplicate login-history surfaces were removed from the Site and Audit pages.
- The legacy «الرسائل» navigation item now renders welcome/daily message management and preserves the separate recent-message deletion function when the account has that permission. The separate duplicate «رسائل الترحيب» sidebar item was removed; the underlying tab route remains compatible.
- Root `index.html` and `public/index.html` are kept byte-identical.
- Regression tests were added for the full-screen layout, left-to-right motion and combined Messages section.

## Not done in this branch

- No production deployment, process restart, database mutation or destructive cleanup.
- No VPN detector or device/IP/country ban registry was guessed into existence; the separate nickname-reveal capability uses a transparent browser-scoped token and is not a ban identity signal.
- No rank quota values or site threshold defaults were changed.
- No global private-file purge, chat-process restart, wall/member pin or name-correlation feature was added.
- The «السجل» table is confirmed from frame 00:41; remaining work is data/retention verification and full visual testing.
- Real-device visual verification and exact-head CI are still required before merge.


## Follow-up — status table and audit-data boundary (2026-12-09)

A full-resolution frame extracted from the supplied video at approximately 00:42 confirms that the «الحالات» page is a row-based event table. Its visible headings include «الحالة», «العضو», «العضو الثاني», and «الغرفة», with a «التالي» pagination control. The previous Rimaz rendering as stacked cards did not match this structure.

The current PR now renders a horizontally scrollable table with those four reference columns, plus the administrator and timestamp, and 20 rows per page with previous/next controls. Search and CSV export include the same visible fields. The server audit record now stores `secondMember` and `room` only when those values are explicitly supplied in the admin request body; the audit projection exposes them only to viewers with `audit_details_view`. Root `index.html` and `public/index.html` remain byte-identical. Regression tests cover the additional privacy-filtered fields and the table/pagination structure.

Important boundary: this is a visual and data-shape improvement to Rimaz's existing successful-admin-request audit log. It does not yet prove complete parity with the reference's legacy event stream: some reference rows may represent chat/room/member events that are not currently written to `adminAuditLogs`, and the second-member/room cells remain blank when the originating request does not explicitly provide them. Do not mark the «الحالات» function fully matched until each required event source is mapped and tested.


## Follow-up — wall post interval from the reference video (2026-12-09)

The original recording at approximately 00:60 shows the Site Administration page with a distinct field «المدة بين رسائل الحائط بالدقيقة», separate from «عدد اللايكات» required for wall posting and wall media. Rimaz previously enforced the likes threshold but had no separate wall-post cooldown setting.

Implemented `wallPostIntervalMinutes` as an independent site setting:
- Admin UI exposes the field with a 0–1440 minute range; zero disables the interval, matching the reference's displayed zero.
- Site-settings API validates integer bounds, persists the value transactionally, and uses zero for legacy databases that do not contain it.
- Wall posting checks the latest post by the same normalized account while inside the existing serialized persistence transaction, before mutating or saving the wall. This makes concurrent requests obey the same cooldown instead of relying on a client-side timer.
- A blocked request returns HTTP 429 with `retryAfterSeconds`; the post is not saved and no socket event is emitted.
- Added isolated policy tests, route tests, site-settings tests, and updated the bounded wall commit fixtures in `verify.js` to inject the new policy dependency.

The cooldown remains independent of the likes threshold (`likeThresholds.wallPost`). No existing like threshold or legacy account permission is changed.


## Follow-up — numeric smiley ordering from the reference video (2026-12-09)

The reference recording around 00:68–00:76 shows the smiley/sticker administration grid with a numeric order field beside each item and a delete control. Rimaz previously supported adding/removing smileys and editing shortcuts, but its admin grid did not expose a persistent numeric order.

Implemented an explicit `sortOrder` field:
- Existing items without an order retain their current array order as their compatibility default.
- The admin grid now exposes a numeric order input for each smiley; saving the item persists both its shortcut and its order.
- The chat-tools API normalizes and returns the catalog sorted by the saved order.
- New uploaded smileys and newly added text emoji receive the next order value automatically.
- The API rejects non-integer values and values outside 1–10000 before changing the catalog.
- Existing catalog safety protections remain in place: permission checks, transactional save/rollback, and protection against accidental empty-catalog deletion.

This change is scoped to the smiley catalog ordering visible in the recording. It does not infer or alter unrelated emoji categories or their artwork.


## Follow-up — room administration table from the reference video (2026-12-09)

The supplied frame at approximately 00:52 shows a three-column room table headed «الغرفة», «صاحب الغرفة», and «إعدادات». Each room's settings cell visibly contains a «الصورة» subsection, an image preview, and separate «تغيير» and «حذف» controls.

The current Rimaz route already stores and returns the room owner, image, room kind, occupancy, capacity, lock state, and existing management actions. The previous admin UI rendered room details and all controls as repeated card-like rows; it did not show the owner column or the reference table structure.

Updated the admin room view to:
- Render the reference's three columns and include the saved room owner.
- Put the image preview and its change/delete controls inside the «الصورة» settings subsection.
- Preserve existing lock/unlock, edit, pin/unpin, and delete-room actions in a compact secondary action area rather than dropping existing capabilities.
- Keep each action behind its existing client visibility and server-side permission checks; no route semantics or room data model changed.
- Keep root `index.html` and `public/index.html` byte-identical.

This is a confirmed structural comparison against the sampled video frame, not a claim of pixel-perfect device rendering. Existing route tests remain the authority for upload authorization, rollback, built-in room protection, and destructive room deletion behavior.


## Follow-up — message-management composer and table from the reference video (2026-12-09)

The supplied frame around 00:56 shows a single message-title field and message-text area, followed by two distinct actions: add to welcome messages and add to daily messages. Beneath them is a table headed «التصنيف», «العنوان», and «الرسالة».

The previous Rimaz page used separate welcome-message and daily-message card editors. This was functionally capable of editing both lists, but did not match the reference's unified composer and classification table.

Updated the admin message section to:
- Use one shared title/text composer with separate green welcome and red daily add actions.
- Display both categories in one three-column table, with per-row enable/disable and delete actions.
- Keep the daily-message interval setting and the separate recent-message deletion tool.
- Preserve the existing server permission, transaction, rollback, message-count bounds, and daily scheduler behavior.
- Persist a bounded optional title on daily-message records for display in the admin table. The scheduler continues to publish the message text only; the new title is metadata and does not alter chat delivery.
- Keep root `index.html` and `public/index.html` byte-identical.

The change maps the visible structure and actions in the supplied frame. It does not claim pixel-perfect device rendering.


## Full nested-control inventory — original recording review (2026-12-09)

The supplied 117.77-second video was reopened and reviewed at one-second intervals. The following inventory records controls visible in the actual recording, including actions nested inside section forms. Timestamps are approximate video seconds; labels are transcribed as legibly as the recording permits. A visible label alone is not proof of its underlying business rule.

### Control-center navigation and nested actions

| Section | Visible nested controls and actions | Implementation review boundary |
|---|---|---|
| السجل | Search field, next-page control, event table with state/member/decoration/IP fields | Login-history page now matches the visible table shape; new records snapshot decoration and exact IP while retaining the anonymized IP field |
| الحالات | Search, next-page control, event table with state/member/second member/room; IP is partially visible at the right edge | Current admin audit log is the correct mapped section; verify event coverage and preserve permission-gated detail fields |
| الأعضاء | The selected page is blank in the supplied frame; no auto-delete period, search fields or table are visible | Current Rimaz users page and member tools remain separate. No automatic account deletion or device/IP search has been inferred from this video | Reference details unavailable; destructive retention behavior remains unimplemented until the actual page is shown |
| الوهمي الناطق | Add/edit virtual account: name, state, avatar upload, room, color, country and extra text field; save; table of avatar/name/rank/country/room/IP | Virtual accounts are separate from human accounts and command bots. The legacy IP column is not permission to invent or collect IPs for virtual accounts |
| الحظر | VPN status; allow-all browser toggle and per-browser choices; allow-all OS toggle and per-OS choices; device/IP/country entry and table with reason/expiry data | Rimaz has limited name/IP ban controls but no browser/OS allowlists, VPN detector or matching device/IP/country table. VPN control is shown as «غير مثبت». Unknown-browser policy, device identifier source, country lookup source and whether rows are deny/allow records are unresolved; these affect who can log in and require an explicit policy before enforcement |
| الصلاحيات | Select rank; edit rank order, group/rank name and icon; checkbox permissions plus four numeric fields: «الطرد»، «الإعلانات»، «أقصى حد للغرف الثابتة» and «الهدايا»; «الباند» is a separate checkbox; save | Rank name/order/icon editing is now implemented for seven fixed rank IDs. Boolean permission toggles exist. The four numeric controls are not implemented yet: the video shows their labels and example values (1000) but not units, time window, reset rules or whether each value is a count/duration. «الباند» remains a distinct boolean toggle. Public searches did not locate authoritative documentation for this exact legacy panel, so persisting guessed quotas would not reproduce the functions safely. |
| فلتر | Word field; separate add-to-allowed, add-to-forbidden and add-to-monitored actions; table classification/word/delete | Allow/block/monitor lists exist. Deleting the filter is distinct from deleting only the monitor log |
| الغرف | Room create/edit/delete, image preview/change/delete, lock/password set/remove, pin/unpin, capacity, type, welcome text and voice microphone settings | Existing room routes and controls are present; retain each action's individual permission and built-in room protections |
| الاشتراكات | Subscription table with remaining days, duration, decoration/member and subscription type; assign/cancel plan controls are part of the current manager | Current plan/assign/cancel flows exist; verify remaining-days calculations and table columns against the reference interaction |
| الرسائل | One title field and message body; separate add-to-welcome and add-to-daily actions; classification/title/message table | Combined composer and table are implemented; daily scheduler and recent-message deletion remain distinct functions |
| إدارة الموقع | Domain selector; site name, page title, description, keywords, JavaScript field for developers; theme/content/button colors; daily-message interval and room-message likes threshold; wall likes/media likes/post interval; guest-entry and registration toggles; thresholds for name/status, avatar, microphone, private conversations, notifications and private media; extra settings; save | Server-validated site settings and nine like thresholds exist. The current deployment is single-domain, so the reference's domain selector has no equivalent yet. Arbitrary JavaScript execution is intentionally not added without a defined safe execution model |
| إضافات — site assets | Logo preview/upload; login banner upload and activation; default user image upload; default room image upload | Site identity assets are distinct from member/rank banners |
| إضافات — catalogs | Add/delete bracelet/accessory icons; add/delete gift icons; add/delete smileys; edit numeric smiley order | Artwork catalogs and smiley ordering exist; verify reference preservation and safe delete behavior |
| إضافات — maintenance | Delete login history; delete status history; delete filter; clear name-detection log; delete private files; delete wall; restart chat; pin wall; pin memberships; reconnect; launch bot; create backup; restore last backup; edit repeat count; add radio URL; database rows with add/download/delete | Each item is separately tracked in the maintenance matrix. Do not merge distinct controls into room pin, wall clear, bot settings or snapshot deletion |

### Nested member/profile popovers visible after the control-center pages

The final part of the recording also shows in-chat profile/settings popovers (approximately 01:22–01:35). They are recorded here to avoid confusing them with admin-center navigation, but remain outside the admin-panel-only implementation scope unless the user explicitly expands scope:

- Profile settings: decoration/name, status, name/font/background colors, save, font-size selection, change/delete avatar, disable private conversations, disable notifications, announcement, room management, password change, control panel and logout.
- Member card: private conversation, notification, likes, send gift, «كشف النكات», delete avatar, banner, kick from room, kick, ban, mute, ignore and «أدوات إدارية».
- The expanded administrative member editor shows decoration, likes, status, group/rank with duration in days, room selection, optional room password and move action.
- Do not modify ordinary chat/profile surfaces as part of the admin-only task. Reuse corresponding server capabilities only when the same permission and target-protection rules are preserved.

### Newly implemented from this pass

- Added owner-only editing of an existing rank's name, order and text symbol, with bounded validation, transactional persistence and rollback on save failure.
- The login-history screen now records and labels failed password attempts alongside successful member/guest logins. It stores only the attempted account name, coarse IP prefix and bounded user-agent string; it never stores the submitted password. Failed-audit persistence errors do not change the authentication response.
- Admin operation-history rows now also carry a privacy-reduced client IP; the IP is projected only to viewers with audit-detail permission and is included in the on-screen filter/export.
- The members page now has a separate searchable/paginated activity table showing the latest successful login per registered member, including masked IP and bounded browser/device user-agent; it is only returned to admins with member-IP permission. The reference's automatic deletion of inactive memberships is not enabled because its destructive retention policy still needs explicit confirmation.
- Moved rank artwork selection into each rank row as a reference-style icon gallery; selecting an icon is persisted through the existing rank-art assignment route. The shared artwork library retains its separate add/delete actions.
- Saved rank order now also determines higher-rank protection; previously the displayed level and the server's hard-coded hierarchy could disagree after an order change.
- Successful rank metadata changes broadcast rank/permission events and refresh connected chat state.
- Added route tests for owner-only access, unknown-rank rejection, name/order/icon bounds, rollback and live-state refresh; added UI navigation assertions.
- This does not add arbitrary rank IDs or the reference's numeric quotas; those remain explicit gaps until their data model and enforcement are established.


## Follow-up — browser and operating-system access controls (2026-12-09)

The full-resolution reference frame at approximately 00:46 shows two independent allowlists inside «الحظر»:
- «السماح بدخول جميع المتصفحات» plus individual Chrome, Safari, Internet Explorer, Android webview, Firefox, Opera, Edge and Samsung Internet choices.
- «السماح بدخول جميع أنظمة التشغيل» plus individual Windows, Android, Windows Phone, Linux, iOS and Mac choices.
- The same frame shows a VPN control marked «غير مثبت», followed by a device/IP/country input and a table. The VPN detector and the meaning/expiry semantics of the device rows are not demonstrated.

Implemented the two evidenced allowlists in Rimaz:
- The moderation panel now loads and saves independent browser and operating-system selections.
- The server applies the selections to member registration, normal login, privileged login, and guest entry. The owner bootstrap and authenticated owner login remain available to prevent an allowlist mistake from locking out the site owner.
- Legacy databases with no saved allowlist retain the previous behavior (all browsers and operating systems allowed).
- When «السماح بدخول جميع…» is disabled, only explicitly checked entries are accepted; unknown clients are rejected rather than silently treated as an allowed browser or OS.
- The policy is saved independently within `siteSettings.clientAccess`, so changing it does not overwrite other site settings. Save failure restores the previous settings.
- Added tests for browser/OS classification, default compatibility, fail-closed selections, authorization, rollback, and the actual entry routes.

Important technical limitation: classification is based on the HTTP `User-Agent` string. MDN documents that user-agent parsing is unreliable and that clients can spoof it; therefore this feature reproduces the reference's access filter but is not a trustworthy device identity or a security boundary. See [MDN — Browser detection using the user agent string](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Browser_detection_using_the_user_agent) and [MDN — User-Agent reduction](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/user-agent_reduction). The VPN control remains visibly «غير مثبت» and is not represented as working detection. The device/IP/country table remains unresolved pending proof of whether entries are bans, allowlist entries, device registrations or temporary restrictions.


## Follow-up — «السجل» page confirmed from frame 00:41 (2026-12-09)

Correction to the earlier audit: the reference video does open «السجل». The full-resolution frame at approximately 00:41 visibly shows a search field, a «التالي» pagination control, and a four-column table: «الحالة»، «العضو»، «الزخرفة»، «الآي بي». Example statuses include «عضو» and «محاولة تخمين رقم سري». This confirms that the page is a login/entry event history rather than an unviewed section.

Implemented the visible table behavior:
- The login history page now renders the four reference columns and supports search plus previous/next pagination over the bounded history response.
- Successful and failed entry events snapshot the member's display decoration at the time of the event; old records fall back to the current profile decoration/name.
- New events retain the existing privacy-reduced IP field and additionally snapshot the exact client IP for the reference table. Full IP is returned only by the site_admin-guarded history endpoint; passwords are never recorded.
- Existing records without the new fields remain readable. Added recorder and route tests for decoration and IP projection.

Privacy trade-off: the reference visibly displays complete IP addresses, so this implementation stores a separate exact clientIp alongside the previously anonymized ip. This is restricted to site administrators and should be treated as personal data with access and retention controls.


## Follow-up — subscription history table (frame 00:54)

The reference subscription screen visibly contains columns for subscription, member, decoration, duration and remaining days. Rimaz now projects these values from each subscription and the member profile, persists the granted duration on assignment, and renders the corresponding table with the existing cancel action. Existing records without a stored duration fall back to the linked plan duration or the start/expiry interval. Added route and UI regression tests.


## Follow-up — «الوهمي الناطق» form and table (frame 00:44)

A zoomed review of the reference frame confirms the form fields: bot name, free-text status, image, room, color, country, and optional IP; the table columns are image, name, rank, country, room, and IP (left to right). Rimaz now stores a separate public status text (without changing the internal availability state), accepts an optional syntactically valid IP as admin-only metadata, and renders the corresponding table. The IP metadata is not exposed in public member/presence payloads. Existing virtual-account behavior for enable/disable and manual speech is preserved.


## Follow-up — shortcuts table (frame 00:53)

The reference shortcuts page shows two inputs («الاختصار» and «الزخرفة»), an add action, and a three-column list («الاختصار»، «الزخرفة»، «حذف»). Rimaz now uses those labels and renders the saved shortcuts in the corresponding table; its existing edit action remains available as an additional convenience.


## Follow-up — filter actions and table (frame 00:51)

The reference «فلتر» page shows one word/phrase field, three distinct actions (add to allowed, forbidden, and monitored words), and a table with classification, word and delete columns. Rimaz now uses that interaction and writes through the existing transactional filter endpoint; each row deletes only from its own classification. Clearing the monitor log remains a separate maintenance action and does not remove the word lists.


## Follow-up — default user and room images (frame 00:65)

The «إضافات» screen shows separate upload controls for the default user image and the default room image, followed by the bracelet/accessory catalog. Rimaz already had a default member avatar and per-room images, but lacked a site-wide default room image. Added a separately managed default-room asset, public settings field and room-list fallback; individual room images still take precedence. The asset upload/delete path uses the existing validated image pipeline and old-file cleanup.


## Follow-up — rank permission quota evidence (frames 00:47–00:48)

A zoomed review distinguishes the «الطرد» numeric input from the separate «الباند» checkbox. The other numeric inputs are «الإعلانات»، «أقصى حد للغرف الثابتة»، and «الهدايا». The video shows example values of 1000 but does not reveal the unit, reset interval, cumulative/per-day semantics, or enforcement rules. Searches for these exact legacy labels did not surface authoritative documentation for this panel. These fields remain unimplemented rather than saving decorative numbers that the server does not enforce.


## Follow-up — operation status labels in «الحالات» (2026-12-09)

Frame 00:42 shows human-readable operation labels such as «تعديل غرفة»، «إنشاء غرفة»، «حذف غرفة»، «توثيق عضوية»، «حذف منشور»، «تعديل إعجابات»، «مسح رسالة عامة» and «تعديل صلاحية». The audit middleware previously fell back to raw HTTP method/path for operations whose request body had no explicit action. Added a centralized route/action-to-label mapper so the «الحالة» column records these readable operation names while preserving the separate member, second-member, room and IP fields. Added tests for room, member, message, wall, likes and rank-permission actions.


## Follow-up — site like-threshold defaults (frames 00:60–00:61)

The reference «إدارة الموقع» screen shows these configured thresholds: profile edits 100, private chats 2000, avatar 10, room microphone 5000, notices 7000, private media 90000, room messages 8, wall posts 10, and wall media 500 likes. Rimaz already enforced these threshold categories server-side, but its fallback defaults differed. The video values are configured values on the reference site, not proof of universal defaults. I kept Rimaz's existing fallback values to avoid silently locking ordinary users out of private chats and other features; the admin controls retain the exact reference labels and allow these values to be entered and saved deliberately. The thresholds continue to be checked at the server action points, not only displayed in the admin form.


## Follow-up — daily message interval (frame 00:58)

The reference site settings screen shows the daily-message interval as 5 minutes. Rimaz's previous fallback was 60 minutes in several independent layers (admin settings, welcome-message API and scheduler), which could make the same setting behave differently when unset. Unified all fallback paths to 5 minutes while preserving any explicitly saved interval, and added a regression test for the legacy/no-value case.


## Follow-up — database rows and backup restore controls (frames 00:78–00:80)

The reference maintenance area shows a database table with ID, database/date and state/action columns; each row has delete and add/restore controls. Rimaz's managed snapshot list previously used cards and only offered restore of the latest snapshot. It now renders an ID/database/state table and allows each saved snapshot to be downloaded, deleted, or individually previewed for restore. Restore remains a two-step operation: inspect the snapshot, then type the exact confirmation phrase before the database is replaced. No restore or deletion was executed during this work.

## External terminology research — 2026-12-09

- The Iraq3 permissions page lists «كشف النكات» separately from «تغيير نكات الأعضاء والزوار». A comparable member-card panel exposes match-reason, source, IP, fingerprint, and device columns. These sources support an account-correlation interpretation, but neither documents the matching key or algorithm. PR37 implements a deliberately narrower browser-scoped token model rather than copying undocumented fingerprint fields.
- That source does not document the exact identifier, correlation method, retention period, or the maintenance log's event schema. PR37 now uses a random browser-scoped UUID stored locally and SHA-256 hashed server-side. It is a same-browser-profile hint, not a verified physical-device identity. IP and User-Agent are not used for account matching.
- The member-card reveal is implemented from the bounded login-history collection (maximum 1000 events). A separate «مسح سجل كشف النكات» event log and clear action remain unimplemented; they must not delete login or moderation history.
- Searches for the exact labels «تثبيت الحائط» and «تثبيت العضويات» did not locate authoritative documentation describing their behavior or scope. They remain distinct from room pinning and are not mapped to existing actions by guesswork.


## Follow-up — remove the extra admin title row to match the reference (2026-12-09)

A direct frame review at approximately 00:38 and 01:18 confirms that the reference admin surface begins immediately with the vertical left navigation and the right-hand section content. There is no separate admin title bar consuming a row above those two columns.

- Removed the extra title/header element from the admin panel markup.
- Changed the admin grid to a single content row: navigation in column 1 and section content in column 2, both starting at the top edge of the panel.
- Preserved the full-width viewport, the reference-proportioned left navigation column, and left-to-right content flow.
- Kept the root and public HTML copies synchronized.
- Added a regression test asserting that no header row is reintroduced.


## Follow-up — maintenance «إضافة بنر» shortcut (2026-12-09)

The reference maintenance screen at approximately 01:18 shows a direct «إضافة بنر» action. Rimaz already had the working rank/chat-banner manager at adminTab('chatbanners'), protected by chat_banners_manage, but maintenance only linked to it under a differently named site-actions shortcut.

- Added the exact «إضافة بنر» label to the maintenance controls.
- The shortcut opens the existing rank/chat-banner manager; it does not create a second upload path or bypass the existing permission.
- Removed the duplicate «بنرات الدردشة» shortcut from the separate site-actions group.
- Kept the owner/rank permission checks and the underlying upload/delete routes unchanged.
- Added a regression test for the label, destination tab and permission gate.


## Follow-up — external terminology research for unclear controls (2026-12-09)

External comparison was performed against public Arabic chat membership/feature pages. These sources are useful corroboration for terminology, not proof that the reference video uses an identical implementation:

- «كشف النكات»: the Iraq3 permissions page lists it separately from nickname editing; the iraq2.net panel exposes match-reason, source, IP, fingerprint, and device fields. This suggests account correlation rather than a simple nickname editor, but does not establish the matching key, signal weighting, retention, or authorization. PR37 implements a separate permission-gated browser-token correlation; it deliberately does not infer device identity from IP/User-Agent or copy undocumented fingerprint fields.
- Numeric rank limits: a separate Arabic chat subscription table lists daily quotas for expulsions, gifts, bans and announcements, plus «عدد تثبيت الغرف» with numeric values (https://chat6.iraq7.net/sub/index.htm). This supports the general pattern that numeric rank fields in these systems can represent action quotas and a maximum number of pinned rooms. It does not prove the reference's reset window or unit for «الطرد»، «الإعلانات»، «الهدايا»، nor the precise semantics of «أقصى حد للغرف الثابتة». Therefore retain these as semantic candidates only; implement quotas only after matching each field to an explicit action counter and reset policy.
- «تثبيت الغرف»: the same comparison table uses «عدد تثبيت الغرف», supporting a count limit on pinned rooms in that separate platform. This is not the same as «تثبيت الحائط» or «تثبيت العضويات» in the reference maintenance panel.
- «تثبيت الحائط» and «تثبيت العضويات»: searches did not find an authoritative explanation of these exact maintenance controls. Similar chat sites expose room pinning and wall posts, but that does not establish whether these controls pin one post, pin a member in a list, pin a subscription, or apply globally. Keep them unmapped; do not reuse room-pin behavior.

Implementation boundary: external sources clarify terminology and likely patterns only. The supplied video remains authoritative for the target UI, and the repository's server-side behavior must be based on verified semantics rather than copying assumptions from another chat platform.


## Follow-up — second external comparison of rank quotas and chat controls (2026-12-09)

A second search pass found two additional public Arabic chat references. They are comparison material only; they are not the supplied reference application and do not prove identical backend semantics:

- Ashkchat's public «اشتراكات السوبر» table lists separate subscription capabilities including الطرد، التنبيهات، الهدايا، تغيير النك، غرف مؤقتة، مسح الحائط، الباند، الإعلان، دخول مخفي، كشف النكات، سحب المايك، تثبيت الغرف، فتح الخاص، إدارة الغرف، لوحة التحكم، والصلاحيات (https://www.ashkchat.com/subs). This confirms these labels coexist as distinct privileges in a comparable Arabic chat product. It does not describe their internal execution or quota units.
- Chat6/Iraq7's public subscription comparison explicitly labels «عدد الطرد من الدردشة في اليوم»، «عدد الطرد من الغرف في اليوم»، «عدد إرسال الهدايا في اليوم»، and «عدد تثبيت الغرف», with numeric examples (https://chat6.iraq7.net/sub/index.htm). This is strong evidence that at least some similar systems model expulsions and gifts as daily counters and room pinning as a maximum count. It still does not prove the target video's four numeric fields use the same reset period or units.
- The same Chat6/Iraq7 table lists «كشف الاسماء (النكات)» separately from «دخول مخفي», «رؤية الايبي», and other privileges. This supports treating name-detection as its own capability, not conflating it with hidden login or IP viewing. It does not disclose its identifier/correlation method or retention model.
- Search results from multiple Sahr0/TigerHost-branded chat pages show a repeated member action menu with «محادثه خاصه»، «تنبيه»، «ارسل هديه»، «كشف النكات»، «الصوره»، «البنر»، «طرد من الغرفه»، «ترقية مراقب»، «طرد»، «باند»، «باند مؤقت»، «اسكات»، «اسكات الحائط»، and «تجاهل» (examples: https://sahr0.com/iqaa-chat and https://sahr0.com/chat-mas). These corroborate the vocabulary and that the actions are distinct menu entries; search-indexed UI text does not reveal the effects or authorization rules.

### Revised confidence for the four numeric rank fields

| Field in the supplied video | What comparison sources support | What remains unknown |
|---|---|---|
| الطرد | Similar chat subscription tables have daily global-kick and room-kick counters | Whether the target field combines both scopes, and whether it resets daily |
| الإعلانات | Comparable products expose announcement as a distinct permission | No reliable source found for a numeric announcement quota or its reset period |
| أقصى حد للغرف الثابتة | Comparable products explicitly expose «عدد تثبيت الغرف» as a numeric count | Whether the target field counts rooms pinned by a rank member, by the whole rank, or globally |
| الهدايا | Comparable products expose daily gift-send counts | Whether the target field is daily, per-member, per-rank, and which gift categories count |

Implementation decision: do not persist or enforce these four values yet. The external comparisons narrow plausible meanings, but only the target's own action handlers and a verified unit/reset policy can determine correct server enforcement. In particular, a daily quota needs a stable actor/action counter and a well-defined reset window; a room-pin maximum needs a clearly defined ownership/scope rule. A UI-only numeric field would be misleading and is not an acceptable substitute.



## Direct frame audit — «إضافات» maintenance screen (reference video, approx. 78 seconds)

The supplied recording was re-opened and the frame at approximately 78 seconds inspected directly. The right-hand maintenance pane visibly contains these controls in this order:

1. حذف سجل الدخول
2. حذف سجل الحالات
3. حذف الفلتر
4. مسح سجل كشف الاسماء
5. حذف ملفات الخاص
6. حذف الحائط
7. إعادة تشغيل الدردشة
8. تثبيت الحائط
9. تثبيت العضويات
10. إعادة الاتصال
11. إضافة بنر
12. إنشاء نسخة احتياطية
13. استعادة آخر نسخة احتياطية
14. عدد مرات التكرار (visible value: 3) with a تعديل button
15. رابط الإذاعة with an ربط button
16. قواعد البيانات / database_state, followed by عدد المستخدمين: 0

The left navigation visible in the same frame is: السجل، الحالات، الأعضاء، الوهمي الناطق، الحظر، الصلاحيات، فلتر، الغرف، الإختصارات، الإشتراكات، الرسائل، إدارة الموقع، إضافات، خروج. The reference is a phone-browser capture with the left navigation occupying roughly 38% of the available page width and the right pane occupying the remainder. This is a direct visual observation, not a claim of pixel-perfect responsive equivalence.

### Current branch mapping, checked against source

| Reference control | Current branch evidence | Status / safe next step |
|---|---|---|
| حذف سجل الدخول | index.html exposes clearLoginHistory(); login-history routes exist and the UI requests confirmation | Existing mapping; compare confirmation and exact deletion scope against video |
| حذف سجل الحالات | No matching status-history deletion handler or endpoint found in the inspected admin routes/UI. Existing admin audit history is a different data set | Missing / unmapped; do not clear audit events or member statuses as a substitute |
| حذف الفلتر | deleteChatFilterRules() calls DELETE /api/admin/chat-filter; server disables the filter and clears blocked/allowed/monitored lists while retaining monitor log | Implemented; distinct from clearing the monitor log |
| مسح سجل كشف الاسماء | No verified name-correlation engine or corresponding log store found | Unimplemented intentionally; do not invent device/IP matching or erase login/audit history under this label |
| حذف ملفات الخاص | Private-media lifecycle and reference-aware cleanup exist, but no matching admin bulk-cleanup control was found | Unmapped; define exact scope and file-reference integrity before any destructive implementation |
| حذف الحائط | Existing wall admin route supports stop/restart/clear/delete-user with role-aware protection | Existing related capability; verify whether the reference button means global clear or another scope before exact mapping |
| إعادة تشغيل الدردشة | No safe, dedicated owner-only application restart operation confirmed in the reference flow | Not implemented; do not equate it with wall restart or expose process restart to rank admins |
| تثبيت الحائط | No wall-post pin field or pin/unpin route found | Unmapped; do not alias to wall clear or room pinning |
| تثبيت العضويات | Presence projection has no pin state or pin/unpin operation | Unmapped; do not assume sorting or pinning a member card |
| إعادة الاتصال | Existing member tools include POST /api/admin/member-reconnect/:name | Existing related capability; compare target selection and result feedback |
| إضافة بنر | Existing chat-banner manager is reused from maintenance | Existing mapping; keep its existing permission and upload path |
| إنشاء نسخة احتياطية / استعادة آخر نسخة احتياطية | Existing backup editor and guarded preview/confirmation workflow are present | Existing capability; preserve two-step restore and never auto-restore |
| عدد مرات التكرار = 3 | Maintenance field persists antiSpam.repeatLimit; public room policy reads it and enforces the configured threshold, while private messages retain an independent fixed threshold | Partially mapped; the current UI explicitly describes the field as public-room repeat protection. Do not extend it to private chat without evidence from the reference |
| رابط الإذاعة | Site settings normalize and persist an HTTP(S) radio URL | Existing mapping; verify the visible bind action's runtime behavior against the reference |
| قواعد البيانات / database_state / عدد المستخدمين | No equivalent live database-state panel was confirmed in the current maintenance pane | Missing / diagnostic-only candidate; determine whether this is a status display or action before adding it |

### Structural mismatch recorded

The current index.html maintenance pane groups the controls into cards (anti-spam, audit, login history, filter, wall, member tools, site/backup). The reference frame shows a much flatter vertical sequence of individual action buttons and inputs, with a blue database heading/table near the bottom. This is a real layout/content mismatch even where some underlying operations already exist. Rebuild the maintenance pane around the observed order only after each action has a verified server mapping; do not make unknown controls clickable placeholders.

### Safety and completion criteria

- No destructive endpoint should be created for «حذف سجل الحالات»، «مسح سجل كشف الاسماء»، or «حذف ملفات الخاص» until its exact data set and retention/authorization rules are verified.
- «إعادة تشغيل الدردشة» must not be implemented as a shell command or process-kill endpoint. If the reference means a UI refresh/reconnect, identify that exact behavior first.
- Pinning wall posts and pinning online members require separate data models and user-visible behavior; they must not share room pinning code by assumption.
- Keep the reference order and left/right geometry as explicit acceptance criteria for the final phone-width visual review.



## Direct video re-check — rank permission editor (approx. 46–50 seconds)

The original recording was sampled again at the permission editor rather than relying on the earlier text-only notes. The visible controls, in vertical order, are:

- Rank selector at the top (sample account shown as `[9999] chatmaster`), followed by rank order, group/rank name, and icon fields.
- A numeric field beside «الطرد» (sample value 1000).
- Independent checkboxes for «حذف الحائط»، «التنبيهات»، «تغيير النك»، «تغيير النكات»، and «الباند».
- A numeric field beside «الإعلانات» (sample value 1000).
- Independent checkboxes for «فتح الخاص»، «نقل من الغرفة»، «إدارة الغرف»، and «إنشاء الغرف».
- A numeric field beside «أقصى حد للغرف الثابتة» (sample value 1000).
- Independent checkboxes for «إدارة العضويات»، «إسكات العضو»، «تعديل لايكات العضو»، «الفلاتر»، «الاشتراكات»، «الاختصارات»، «رسائل الدردشة»، «فلتر المراقبة»، and «تعديل الصلاحيات».
- A numeric field beside «الهدايا» (sample value 1000).
- Independent checkboxes for «كشف النكات»، «لوحة التحكم»، «الغرف الممتلئة والمغلقة»، «حذف صورة العضو»، and «حذف الرسائل العامة».
- A final save button appears below the permission list.

The numeric values 1000 are what the recording displays in that sample; they are not proven defaults or universal limits. The recording does not reveal whether each numeric field is a daily quota, lifetime quota, per-room quota, or a maximum concurrent resource count. Do not persist 1000 as a new default or enforce an assumed reset period.

### Confirmed implementation gap in the current branch

- The current `GET /api/admin/permissions` response exposes only rank permission key arrays plus the catalog/defaults. The `PUT` route validates and persists only `permissions: string[]`; there is no rank quota object or validation for the three visible numeric fields.
- The current browser editor (`adminRankPermissionEditor()`) renders grouped checkboxes only. It does not render the numeric inputs shown beside «الطرد»، «الإعلانات»، «أقصى حد للغرف الثابتة»، and «الهدايا», and therefore cannot save or enforce those values.
- Several visible legacy labels have plausible existing capability counterparts (for example, public-message deletion maps to `messages_delete`, profile-photo deletion to `avatar_delete`, and room management to the room-management capabilities). That mapping does not provide the missing numeric quota semantics.
- The repository has no verified quota counter/reset implementation for these rank-scoped controls. A UI-only numeric field would falsely imply enforcement; the correct implementation needs a documented unit, scope, reset rule, and an action-level server check for each quota.

### External terminology clue (not target-system proof)

A public Iraqi chat subscription/rules page describes announcement allowance as a daily quota and fixed-room creation as one persistent room for a subscription. This supports the possibility that the reference numeric fields represent usage/resource limits, but it does not prove that the target admin panel uses the same units or enforcement model. Keep the target's four numeric values unresolved until the reference interaction or its original server behavior is verified.


## Direct video re-check — create-room dialog (approx. 00:06–00:20)

The supplied recording was re-opened at the room creation dialog. The visible form includes a room name, description, welcome message, required entry likes, password, capacity, a room-pin option, microphone-related control, room image picker/preview, and a color swatch. The dialog's create action is visible. The room list behind it shows the new room after creation.

### Confirmed gap and implementation

The previous Rimaz admin create form had no password field; an administrator had to create the room and then use the separate room-lock action. This did not match the single-dialog flow shown in the recording. The admin create endpoint now accepts an optional room password, validates the 128-character limit, hashes it with the existing bcrypt dependency before persistence, and stores only the hash as `passwordHash`. The create response deliberately omits the hash. The browser form submits the password as part of the same create request, and `index.html` plus `public/index.html` are kept in sync.

The route test now checks that a password-protected room is created with a stored hash, that the hash is not returned to the browser, and that overlong passwords are rejected. This implements the observed password-on-create behavior without changing the existing later lock/unlock controls. The recording does not establish whether a blank password should be rejected or whether a password is mandatory; Rimaz keeps it optional so administrators can still create open rooms.


### Additional room-form mismatch — color control

The same creation dialog shows a multi-color swatch/palette with a blue selection. Rimaz currently offers only the two stored room themes `red` and `black`, and the room-list renderer maps those themes to fixed CSS colors. The recording does not conclusively show whether the chosen color controls the room tile background, room name, or another room decoration. This is a confirmed UI/model mismatch but its rendering target is unresolved; do not silently map the palette to the site's global theme colors or choose an arbitrary room-card property. Verify the color's effect in the room list/edit flow before adding a persisted custom-color field and renderer.


### Direct visual re-check — room color swatch (00:13–00:18; edit dialog 00:27–00:29)

The recording shows a native color-picker palette attached to the room color swatch. After selecting a saturated blue, the created room's name appears blue in the room list; the row background remains light. The edit-room dialog exposes the same swatch again. This supports treating the selected value as the room-name text color rather than changing the entire room tile background.

Rimaz now stores a validated six-digit hex `nameColor` per room, exposes an HTML color input during creation, applies the color to the room title, and accepts validated color updates through the existing room-edit endpoint. Startup normalization preserves valid custom colors and assigns a safe fallback to older rooms. Invalid CSS values are rejected before any partial room mutation. The reference edit dialog is richer than Rimaz's current prompt-based edit flow; the color value can be changed there today, but the overall dialog layout still needs matching work.


### Direct video re-check — «تشغيل المايك» checkbox (00:17–00:18; edit dialog 00:27–00:29)

The create and edit dialogs both show a standalone checkbox labeled «تشغيل المايك». It is separate from the room password and room capacity. Rimaz previously exposed a room-kind dropdown (public/private/voice) instead, which did not match this control.

The admin create form now uses the standalone checkbox and keeps room access kind separate; enabling it stores `micEnabled: true` and provisions the existing five-seat default. The server-side join gate, microphone request handler, room voice-state runtime, and client room bar now recognize either a legacy `kind: 'voice'` room or an ordinary room with `micEnabled: true`. Existing legacy voice rooms are migrated to `micEnabled: true`; other existing rooms default off. The global `voiceRooms` site-module gate, microphone eligibility/seat checks, and WebRTC peer authorization remain in force.

The edit screen now exposes the setting through the current edit action, but its prompt-based flow still does not match the reference's full edit dialog layout. The microphone toggle's behavior is implemented; the richer edit dialog and its image/save/delete arrangement remain a visual/interaction gap.


## Full reference-video inventory pass — 2026-12-09

Source inspected directly: `SVID_20261206_143509_1.mp4` (117.77 seconds). Sampled the full clip at two-second intervals in six overlapping contact sheets. This pass is inventory-only; no application source was changed.

### Video navigation and visible sections
The reference admin navigation shows: السجل، الحالات، الأعضاء، الوهمي الناطق، الحظر، الصلاحيات، فلتر، الغرف، الاختصارات، الاشتراكات، الرسائل، إدارة الموقع، إضافات، خروج. The clip also shows the admin side menu opened while chat remains visible, several modal forms, profile/member actions, audio/radio playback, and long settings/catalog pages. The source video is a mobile capture; it does not by itself prove desktop layout behavior.

### Additional nested controls visible in the source
- **الوهمي الناطق:** add/edit form includes username, password, room, status/role-like selection, profile image, color, and save/cancel; a separate color palette is shown. The clip demonstrates returning to the virtual-account list after form interaction.
- **الصلاحيات:** rank editor includes rank name and icon selection, color selection, numeric quota/limit fields, many individual permission checkboxes, and rank ordering/list management. The numeric fields and their server-side enforcement must be audited independently; merely saving a rank record is not proof that the quotas affect runtime actions.
- **فلتر:** multiple filter rule groups and controls are visible, including enable/disable and management actions. Current backend exposes update/delete of filter configuration and a separate monitor-log delete route; exact parity for each visible rule type still requires field-by-field UI/API comparison.
- **الغرف:** list and room administration controls are visible alongside the main settings pages. Current backend has create, edit, delete, lock/unlock, image upload/delete, and pin/unpin endpoints. Presence of these routes does not prove every video control is wired to the matching route or that each permission is exposed in the UI.
- **الاختصارات / السميلات / الهدايا:** the clip shows extensive icon/smiley catalogs with add/remove and ordering-style controls, plus image-based assets. Current backend has chat-tools read/update, smiley upload, gift assignment/deletion and catalog upload/delete. Exact parity of per-item fields, ordering, and the visible catalog interactions remains to be checked.
- **الاشتراكات:** the clip shows a subscription/member list and forms for assigning/editing membership information. Current backend exposes plan list/create/delete and assignment/cancellation; duration, expiry, remaining time, decorations and member-level behavior need separate field and runtime verification.
- **الرسائل:** the clip shows multiple message/configuration controls and editable text fields. Current backend exposes welcome-message read/update and announcement CRUD; each visible message type and its delivery schedule must be mapped separately.
- **إدارة الموقع / الإضافات:** the clip shows a long settings form, numeric fields, checkboxes, image slots, banners, and catalog-like sections. Current backend has site settings/assets, ad campaigns, gifts, smileys, roles, banners, and control-center module settings. Do not treat the existence of these route families as proof that all reference fields or defaults are present.
- **الصوت/رابط الإذاعة:** the clip visibly opens an audio player after using a site control. Existing site settings include radio-related configuration; verify URL validation, enable/disable behavior, and whether the exact player control is connected to that setting.

### Server route inventory observed in current branch
- Virtual accounts: `GET/PUT /api/admin/bots`.
- Rooms: `POST /api/admin/room`, lock/unlock, image upload/delete, pin/unpin, `PATCH/DELETE /api/admin/room/:id`.
- Room moderation: kick, mute/unmute, ban/unban.
- Subscriptions: list, plan create/delete, assign, cancel.
- Welcome messages: list and update.
- Site: settings read/update and site asset upload/state/delete.
- Gifts: assign/delete, gift catalog upload/delete, VIP grant/revoke.
- Filter: update/delete configuration and delete monitor log.
- Login history: list/delete.
- Ads: list/create/update/delete and public read.
- Backups: list/create/download/delete snapshots; full restore preview and confirm.
- Chat tools: read shortcuts/smileys/gifts, upload smiley, update shortcuts and smileys.
- Control center: read/update module settings.

### Inventory-only status — not a final functional verdict
The following are **confirmed route families**, not yet marked complete: virtual accounts, room management, room moderation, subscriptions, welcome messages, site settings/assets, gifts, filter, login history, ads, backups/restore, chat tools, control center. For each family, the remaining comparison is: map every source-video control to the exact frontend handler and endpoint; verify request fields and response handling; verify server permission and persistence; then exercise its success, failure, and boundary cases.

### Explicit unresolved items
- Four numeric permission quotas seen in the reference still lack confirmed end-to-end runtime enforcement.
- Advanced ban fields (device, IP, country, duration, reason) still lack a proven one-to-one mapping to persistent ban records and enforcement.
- «كشف النكات» now has a permission-gated member action and `/api/admin/member-nicknames/:name` route; it uses a browser-scoped random token and does not claim physical-device identity.
- «ترقية مراقب» has no confirmed independent matching action in the member-card route inventory.
- The reference clip alone does not define exact semantics for ambiguous/destructive maintenance actions; do not infer them.


## UI-to-API wiring pass — nested workflows (2026-12-09)

This pass cross-checked the video contact sheets against the actual frontend event handlers in `index.html` and the registered admin route families. Inventory only; no runtime source changes.

### Confirmed frontend-to-backend connections
- **Virtual accounts / الوهمي الناطق:** the `virtualaccounts` tab calls `GET /api/admin/virtual-accounts`; create uses `POST`; image upload uses `POST /:id/image`; edit and enable/disable use `PATCH /:id`; speaking uses `POST /:id/speak`; delete uses `DELETE /:id`. The separate `bots` tab is not the virtual-account editor: it manages welcome, anti-spam, games, stats and admin-command bot settings. Keep these two features distinct in the final comparison.
- **Rooms:** create, lock/unlock, pin/unpin, image upload/delete and edit/delete have frontend handlers targeting the corresponding room endpoints. The lock handler currently collects the password through browser `prompt()`, which is a UI mismatch if the reference expects an in-panel form.
- **Subscriptions:** plan create, edit, delete, assign/renew and cancel are wired to backend endpoints. Plan editing currently uses a sequence of browser `prompt()` calls rather than an inline edit form; this is a confirmed interaction mismatch, not a missing backend operation.
- **Welcome/daily messages:** frontend loads and saves welcome messages, daily messages and a daily interval through the same endpoint. The UI validates non-empty text and interval 1–1440 minutes before saving.
- **Ads:** create campaign with image/title/URL/start/end, toggle enabled state, and delete are wired. Need separate review of reference image dimensions, scheduling defaults, preview and validation parity.
- **Chat tools:** shortcuts and smileys share a save endpoint; smiley upload is separate. Existing frontend cache invalidation and response checks are present. The reference contains large icon/smiley grids, so exact item-level ordering, delete, and numeric input behavior remain to be matched.
- **Backups:** snapshot create/download/delete are wired. Snapshot restore has a preview/confirm flow. Full archive restore accepts TAR.GZ/TGZ, previews contents and requires a confirmation phrase before replacing database and public images. The reference video does not establish whether its restore button means this full-archive operation or the narrower database snapshot restore; keep this mapping unresolved until matching the exact control.
- **Control center:** five modules are exposed as toggles (wall, private chat, voice rooms, video calls, gifts). Backend save is separate from site identity/settings.
- **Rank permissions:** rank permission checkboxes and account-specific permission overrides/reset are wired. The four numeric quota fields visible in the reference are still not confirmed as first-class persisted fields enforced at the corresponding runtime action points.
- **Filter:** the UI explicitly confirms that bulk delete disables the filter and empties allow/block/monitor lists while retaining the monitor log. This is a distinct behavior; it must not be described as deleting the monitor log.

### Confirmed interface mismatches from current frontend code
1. Room lock password entry uses browser prompt instead of a persistent in-panel dialog/form.
2. Subscription plan edit uses sequential browser prompts instead of a structured edit form.
3. Existing UI exposes separate tabs for virtual accounts and chat bot settings; the reference's «الوهمي الناطق» must map only to virtual accounts, not bot configuration.
4. Several admin sections are represented by internal tab aliases (for example `statuses`, `moderation`, `membertools`, `virtualaccounts`, `rankpermissions`); exact Arabic title, ordering and entry point should be compared against the reference navigation rather than inferred from tab identifiers.

### Remaining high-priority inventory checks
- Match every video button in the member profile action strip to a distinct frontend handler and server route, including «كشف النكات» and «ترقية مراقب».
- Compare every room editor field (name, description, welcome text, password, color, pin, likes threshold, capacity, type, mic enablement/count, image) to route validation and actual room behavior.
- Compare all subscription member-row fields (start/end/remaining time, plan, decoration) with the API response and member display; do not assume the plan duration alone implements every field.
- Map every site-settings input to a persisted property and its actual consumer in public/client code.
- Match smiley/gift/rank artwork catalogs, ordering controls and per-item deletion to their stored IDs and upload routes.


## Room editor field-by-field review — 2026-12-09

Compared the visible room form/editor in the source contact sheets with `createRoom`, `editRoom`, `saveRoomEdit` and `lib/admin/room-administration-routes.js`.

### Fields with a confirmed path
- Room name: create/edit, cleaned and length-limited; duplicate names rejected.
- Description: create/edit, capped at 160 characters.
- Welcome message: create/edit, capped at 500 characters.
- Room password: create stores a bcrypt hash; edit submits a separate lock request; unlock deletes the stored hash.
- Name color: create/edit, strict six-digit hex validation.
- Pin: create accepts a pinned flag subject to `room_pin`; separate pin/unpin routes exist.
- Required likes: create/edit, integer range 0–1,000,000.
- Capacity: create/edit, bounded 2–200.
- Microphone enabled/count: create/edit, count bounded 1–20 when enabled.
- Room image: upload/delete with image validation and cleanup of unreferenced prior uploads.
- Room kind: backend supports public/private/voice on edit; create endpoint accepts public/private/voice.

### Confirmed mismatches / risks to keep in the inventory
1. The current create form uses `kind='public'` and a five-seat microphone default. The supplied reference dialog shows a «تشغيل المايك» checkbox but no room-kind selector or mic-count field, so this is **not** a confirmed video-parity gap. Do not add controls the reference does not show; retain the current default unless another source establishes a required room type or seat-count control.
2. **Room create/edit partial-save defect (fixed in PR #37):** room creation with an image and room editing with an image/password previously required multiple requests. A later failure could leave earlier changes committed. The admin create and edit endpoints now accept the optional image together with the room fields and password, validate the uploaded image, recheck the relevant permissions inside the persistence transaction, and commit the room record once. Failed persistence restores the old room record and removes the staged image; a replaced old image is cleaned only after a successful commit.
3. **Room edit does not expose the room theme field**, although the backend PATCH supports `theme` values `black` and `red`. The video contact sheets show color controls; exact meaning (name color vs room theme) must be matched before calling this a missing feature.
4. The room create form includes a password and pinned flag, but the edit modal does not expose pin/unpin or theme; those controls are separate in the room list. This may be a layout difference rather than missing functionality.
5. The lock/unlock routes require `room_lock`; pin/unpin requires `room_pin`; image changes require `room_image_manage`; edit and delete are separately permission-gated. This is stronger than relying on hidden UI controls alone.

PR #37 follow-up implementation: the room create/edit persistence sequence was consolidated into a single transaction after this inventory review. Regression tests cover successful multipart creation/edit, failed-save rollback, staged-file cleanup, and image-permission denial before multipart parsing.


## Site settings and built-in add-ons — field and persistence pass (2026-12-09)

Compared the full `t==='site'` frontend template, `saveSiteSettings()`, public settings consumer, and `lib/admin/site-settings-routes.js`. Inventory only; no application source changes.

### Site settings fields confirmed in the current UI and backend
- Site identity: site name, tagline, notice, SEO title/description/keywords.
- Theme: site background/theme color, content color, button color.
- Registration and guest entry toggles.
- Daily message interval and wall-post interval.
- Radio station URL, validated as HTTP(S), max 2048 chars, with no embedded credentials. Public settings feed a chat audio player; audio is not autoplayed and requires member interaction.
- Nine like thresholds: profile/name/status, private chat, avatar, room microphone, notices, private media, room messages, wall posts, wall media. Server validates integer values 0–1,000,000 and returns the settings to public consumers.
- Five built-in module toggles: wall, private chat, voice rooms, video calls, gifts. The separate control center uses the same module key set; these are built-in feature switches, not an external plugin loader.
- Health diagnostics and database/full backup download/restore tools are visible in the same site tab but are separate workflows.

### Site-identity parity and persistence findings (corrected in PR #37 follow-up)
- Backend asset route supports four asset keys: `logo`, `loginBanner`, `defaultAvatar`, and `defaultRoomImage`.
- The embedded identity card inside the general «إدارة الموقع» form shows three assets (logo, login banner, default member avatar). The separate «هوية الموقع» (`siteidentity`) view does expose the fourth `defaultRoomImage` file input, preview, upload, and delete controls. Therefore the asset is not wholly missing from the UI; its management is split across two views.
- `deleteSiteAsset()` originally omitted `defaultRoomImage` from its preview map. This was corrected in PR #37 by adding `siteDefaultRoomImagePreview`, so deleting the asset clears its visible preview as well.
- **Persistence-loss defect (fixed in PR #37):** `PUT /api/admin/site-settings` originally reconstructed `db.siteSettings` without carrying forward `defaultRoomImageUrl`, so an unrelated settings save could silently remove the configured room image. The settings object now preserves the existing URL, includes it in the change event, and has regression coverage for database persistence and public settings. The public settings endpoint does expose `defaultRoomImageUrl`, so this is a confirmed cross-layer omission.
- Public settings exposes `defaultRoomImageUrl`, and the dedicated «هوية الموقع» view provides its management controls. The remaining confirmed defect was loss of this URL during an unrelated settings save; that persistence issue and the delete-preview mapping were corrected in the PR #37 follow-up.

### Permission split observed
- General site settings require owner or `site_admin`.
- Site identity asset upload/delete and banner enabled state require owner or `site_identity_manage`.
- The UI hides identity controls for users lacking `site_identity_manage`, while still allowing the rest of the site settings to be shown to users with `site_admin`. This is an intentional distinct permission boundary in the current route code; compare with reference role design before consolidating permissions.

### Other confirmed behavior and parity notes
- The radio URL is stored in site settings and emitted through `site-settings-changed`; the public settings consumer updates the player source. This confirms an end-to-end setting/player connection, not a guarantee every arbitrary HTTP audio URL is stream-compatible.
- Site settings save sends all nine like-threshold values and all five module flags. The server accepts partial threshold updates but reconstructs module flags from known keys only.
- Site asset upload validates image content and MIME type, persists the new URL, and removes the prior upload only when no longer referenced. The route is not a generic external extension installer.
- The site tab exposes both database-only JSON and full TAR.GZ backup/restore. The two restore workflows have different file formats and scope; they must not be treated as interchangeable.

### Still to inspect in the next inventory pass
- Gift catalog item fields and ordering/delete behavior, including separate regular and VIP catalogs.
- Whether the reference video shows a gift editor or only member gift assignment.
- Exact banner/advertisement UI fields and whether image preview/edit is available after creation.
- Every visible add-on section and its frontend route mapping; distinguish built-in modules from asset catalogs and feature toggles.


## Gift and chat-tool catalog workflows — UI/API pass (2026-12-09)

Compared the gift administration UI, gift picker, smiley/shortcut management handlers and their route implementations. Inventory only; no runtime source changes.

### Gift catalog and member assignment
- The admin gifts tab has a recipient selector, list of gifts already assigned to that recipient with removal actions, regular animated-GIF catalog, upload/name form, catalog delete action, and a separate VIP catalog.
- Regular gift upload uses a GIF-only file picker; the backend upload route uses `uploadSmallImage`, validates uploaded image content and GIF frame structure, then stores a catalog item. The catalog deletion route removes the item and cleans an unreferenced uploaded image.
- Sending a selected gift is a separate action from catalog management. The recipient and catalog item ID are sent to `POST /api/admin/gift`; the server requires the gift module to be enabled, the `gifts` permission, an existing target, and a catalog ID that exists in the selected regular/VIP catalog. It does not trust client-supplied art/image values as the authoritative catalog record.
- Removing an assigned gift is separate from deleting a catalog entry. These two controls have different effects and must remain distinct.
- VIP management is separate: grant duration is collected through a browser prompt (1–365 days) and confirmation; revoke is a separate action. VIP gift catalog upload/delete uses `gift_catalog_manage`, while granting/revoking membership uses `vip`.
- Confirmed UI mismatch: VIP grant duration uses a browser prompt instead of a structured inline field/form. This is an interaction difference from a reference modal if the video shows an embedded form.
- The regular and VIP catalog lists expose deletion but no visible reorder control in the inspected gift tab. Catalog order therefore follows stored array order; do not assume drag/drop or sort-order management exists.

### Smiley catalog and shortcuts
- `GET /api/chat-tools` returns shortcuts and smileys to authenticated users; gift catalogs are returned only when the gift module is enabled and the user has gift permission.
- Smiley upload accepts GIF/PNG/JPEG/WEBP, requires a non-empty shortcut, rejects duplicate shortcuts, and assigns a monotonically increasing `sortOrder`.
- The shared save route validates shortcut count (max 100), smiley count (max 450), required shortcut title/text, icon presence and numeric sort order (1–10000). It sorts smileys by `sortOrder`, and protects against accidental empty-catalog replacement unless explicit confirmation is sent.
- Deleting a shortcut or smiley is implemented by saving a filtered collection. Uploaded smiley files are removed only when no longer referenced.
- UI includes per-smiley shortcut and order inputs, plus delete actions; ordering is numeric rather than a demonstrated drag-and-drop interaction. The reference-video comparison must distinguish a displayed order number from any unverified drag gesture.
- The route currently accepts a shortcut field on a smiley and the frontend resolves both shortcut titles and smiley shortcuts during message composition. The exact expansion/precedence behavior is a runtime feature, not merely an admin catalog display.

### Remaining checks
- Verify the source video’s exact gift fields (name, image, category, price/coins if shown) against stored catalog schemas. The admin regular-GIF upload UI shown in code collects only a name and GIF file; no price field is exposed there.
- Verify the VIP catalog image upload field and file-size/format limits against the reference.
- Verify whether the video shows per-item smiley icon replacement or only upload/add/delete/order/shortcut editing.
- Verify that every UI delete button refreshes the active cached catalog and all client pickers, not only the admin list.


## Ads and subscriptions — form-to-runtime comparison (2026-12-09)

Compared the current admin forms and handlers in `index.html` with the ad and subscription route implementations. This is still the inventory phase; no application runtime source was changed.

### Advertising campaigns
**Current UI fields:** image (PNG/JPEG/WEBP/GIF), title (60 chars), destination URL (500 chars), start datetime, end datetime; existing campaign rows show image, title, enabled state and end date, with enable/disable and delete actions.

**Backend behavior confirmed:**
- Create requires `ads_manage`, validates title length (at least 2), HTTP(S) URL prefix, valid start/end ordering, and an image; default start is now and no end date is allowed.
- Public delivery returns only enabled campaigns whose start has passed and end has not passed, capped at five items, with a 30-second public cache.
- Enable/disable and delete are separately permission-gated; delete removes the uploaded image only if it is no longer referenced.
- Campaign creation and mutation are persisted transactionally and audited.

**Confirmed gaps / risks:**
1. UI does not expose an initial enabled/disabled checkbox, although the create API supports `enabled`; new campaigns default enabled.
2. Existing campaign UI does not expose editing title, URL, image, start/end dates. The PATCH route supports enabled and title only; there is no complete edit workflow for the other fields.
3. UI accepts GIF as an image format; route validates image content. Need compare the exact reference banner/ad image requirements (static vs animated, dimensions/aspect ratio) before deciding whether that is a mismatch.
4. Start/end datetime inputs convert local values to ISO UTC before submission; public delivery compares timestamps. This is a valid normalization path, but timezone display and boundary behavior should be tested.
5. Campaign rows display end date but not start date, URL, impressions or clicks even though some are stored. Do not infer that the video requires those fields unless visible there.

### Subscription plans and member records
**Current UI fields:** plan name, duration in days, price/short label, description, VIP-grant toggle; assign form has target account, plan and optional duration override. Member rows show plan, account, decoration, duration, remaining days and cancel action.

**Backend behavior confirmed:**
- Plan create/update validates name and duration 1–3650 days; persists description, price label, enabled and grantsVip.
- Assignment checks target exists and is not owner, plan exists and is enabled, and duration is in range. Existing active subscription can be extended; records preserve history.
- API derives remaining days from expiry, returns duration and decoration, sorts newest updates first, and reports duplicate overlapping active subscriptions.
- Cancellation selects the exact subscription ID and rejects ambiguous account-only cancellation when multiple active subscriptions exist.
- Plan deletion leaves historical subscription records intact.

**Confirmed UI/backend mismatch:**
1. Plan edit uses four sequential browser prompts (name, duration, price, description), not an in-panel structured editor. The UI handler also passes `grantsVip` captured from the row, so there is no way to change that toggle during edit.
2. The list does not expose start date, expiry date, or explicit plan status beyond active/expired/cancelled; it shows remaining days only. The source video’s visible subscription columns should be matched exactly before adding fields.
3. The “price” is a display label only. The UI explicitly states there is no online payment gateway; do not interpret it as billing or payment processing.
4. The current UI has no explicit per-member decoration edit action in the subscription table; decoration is derived from the member display name.
5. API response includes plan and subscription information, but exact decoration and duration semantics should be tested for legacy records lacking planId/durationDays.

### Current phase conclusion
Advertising and subscription CRUD are not wholly missing: core create/assign/toggle/cancel/delete paths exist. The main proven parity issues are incomplete campaign editing and prompt-based subscription-plan editing; remaining video-specific differences must be evidenced from the exact visible controls, not guessed.


## Ban and client-access policy — enforcement-level comparison (2026-12-09)

Compared `member-action-routes.js`, `room-moderation-routes.js`, `client-access-routes.js`, `client-access-policy.js`, and the frontend moderation/client-access handlers. Inventory only; no runtime source changes.

### Current ban behavior in the backend
- **Room ban:** stored per room as `{name, until}` for 15 minutes. It removes matching active sessions from that room. Unban removes the account from that room's ban list.
- **Global ban:** stored by normalized account name for 5 minutes. It also stores IP bans only for IPs observed among that account's currently connected sockets at the time of the action. It then removes the account from chat.
- **Room kick / mute:** separate actions; room kick is immediate runtime removal, while mute persists a room-level member list. Room unmute and unban have separate endpoints.
- **Rank/owner protection:** owner targets are protected from non-owner actions; higher-rank target checks are applied in the moderation flows.
- **Audit:** these moderation routes do not show a reason field in the action payload or a per-ban operator/reason record in the stored ban shape.

### Confirmed differences from the advanced ban controls shown in the reference
1. There is no confirmed one-to-one backend support for a selectable ban duration: current global ban is fixed at 5 minutes and room ban fixed at 15 minutes.
2. There is no persistent device identifier ban, country ban, or reason field in the inspected ban records.
3. IP blocking is partial: global ban copies IPs only from sessions currently connected at ban time. It is not a durable IP-history lookup and does not discover offline account IPs.
4. The moderation UI handler submits only `name`, `room`, and `action`; no device, IP, country, duration, or reason values are submitted by that control.
5. The client-access panel is a separate feature: it allowlists browsers and operating systems based on User-Agent classification. It is not an IP/device/country ban system. The code itself warns User-Agent can be forged.
6. VPN detection is explicitly shown as “غير مثبت”; no provider-backed VPN signal is configured. Do not treat browser/OS classification as VPN detection.
7. Room moderation and global moderation have different scopes and durations. A room ban must not be described as a global account ban.

### Security / semantics notes
- User-Agent classification is a coarse compatibility gate, not a reliable device identity.
- IP addresses observed at ban time may be shared by multiple users (carrier NAT, household networks) or change; IP enforcement needs careful scope, expiry and audit semantics before extending it.
- A device ban requires a defined, privacy-respecting device signal and retention policy; do not invent fingerprinting or claim a browser User-Agent is a device ID.
- Country restriction requires a trusted IP-geolocation source and an explicit policy for unknown locations. No such source is evidenced in the current implementation.
- Any future ban form should submit structured fields and be enforced server-side, with exact scope and expiry stored transactionally and a reason/operator audit record. These are requirements for the later repair phase, not implementation assumptions.

### Inventory verdict
Advanced ban parity is **not present**. Current code supports fixed-duration room/global bans and a separate browser/OS allowlist. Device, country, custom duration and reason are unimplemented or unverified.


## Follow-up — default room image preservation and deletion (2026-12-09)

A focused review found that the dedicated «هوية الموقع» page already had a default-room-image upload/delete control, but the adjacent general settings PUT handler rebuilt the settings object without carrying that URL forward. This caused an unrelated settings save to drop the configured default room image. The delete handler also did not clear the matching preview element in the browser.

Corrected in PR #37:
- Preserve `defaultRoomImageUrl` when saving unrelated site settings; do not accept a client-supplied URL as a substitute for the validated asset-upload route.
- Include the retained/current default room image URL in site-settings change events emitted by settings save, asset upload/delete, and banner-state updates.
- Clear `siteDefaultRoomImagePreview` when the room image is deleted.
- Add route regression tests for unrelated-save preservation, public settings exposure, broadcast payload, upload notification, and delete cleanup.
- Keep `index.html` and `public/index.html` byte-identical.

This is a confirmed data-preservation defect, not a new feature or a visual-only patch. No production data or uploaded files were changed.


## Follow-up — atomic room create/edit workflows (2026-12-09)

The room create dialog in the supplied video contains room name, description, welcome message, required entry likes, password, capacity, pin, microphone enablement, room image, name-color swatch, and a create action. The edit dialog shows the corresponding editable values and save/delete actions.

PR #37 now sends an optional image with the room form rather than creating/updating the room and uploading the image as a second request. The PATCH route also accepts an optional new password in that same request. The server validates the uploaded image, verifies image/lock/edit permissions, rechecks relevant permissions inside the persistence transaction, and persists all submitted room changes once. On failure it restores the previous room object and removes the staged image; on success it removes a replaced image only after the new reference is committed. The edit response omits `passwordHash`.

The browser create and edit handlers now issue one request per save. Regression tests cover the multipart create/edit success paths, save-failure rollback, upload cleanup, and image permission rejection before multipart parsing. The JSON-only legacy request path remains supported for callers that do not upload an image.


## Follow-up — visual alignment pass (2026-12-09)

The video was re-opened and sampled at the navigation and main-panel portions (approximately 00:38–01:20). This pass is presentation-only; no admin action, API route, permission rule, or persistence behavior was intentionally changed.

Visual changes applied in PR #37:
- Sidebar width now follows the reference proportion (about 39% on the 590px recording viewport, capped at 230px on wider screens).
- Sidebar background is white with a single divider; menu entries are plain text rows rather than individually boxed white buttons.
- Selected navigation item uses the reference blue fill; the exit action is black with white text.
- Main-panel section headings use compact blue labels; default action buttons are blue, destructive actions red, and save actions green.
- Admin cards, labels, fields, and spacing are compacted toward the reference's white form/table surface.

Confirmed navigation order remains: السجل، الحالات، الأعضاء، الوهمي الناطق، الحظر، الصلاحيات، فلتر، الغرف، الاختصارات، الاشتراكات، الرسائل، إدارة الموقع، إضافات، خروج (subject to permission filtering).

Scope boundary: this pass does not claim that every section has reached pixel-level parity. The next visual pass must compare the room list/editor, rank-permission matrix, site settings, add-ons/maintenance, and member/profile views individually against their corresponding video frames. Only after the visual inventory is complete should we audit each visible control's behavior, one by one.


### Visual pass status after the sampled-frame comparison

Additional sampled frames confirm the reference's blue table-header treatment on the room list (00:52), subscription table (00:54), and message table (00:56). The shared admin table header now uses the same blue/white treatment; the room table already had a dedicated blue header style. The site settings screen (00:58–01:04) is a long, narrow, vertically scrolling form; the add-ons/maintenance screen (01:18–01:20) uses compact colored action controls on a white surface.

Still recorded as visual/control-surface gaps for the next presentation pass:
- The reference ban page includes an additional device/IP/country entry area and a table with reason/expiry fields. Current UI only presents the browser/OS allowlist and the separate fixed-scope moderation controls; no dummy fields or nonfunctional buttons have been added.
- The reference permissions page includes rank metadata and numeric quota inputs alongside its permission toggles. Current UI is a granular permission matrix; the rank metadata/quota surface is not yet visually represented.
- The reference member page is blank in the captured frame around 00:43, so no extra member controls are inferred from this video.
- The room list and subscription table structure are present; their remaining column widths, row density, and narrow-screen horizontal scrolling still need a dedicated visual check.


### Follow-up — table scrolling and virtual-account form (2026-12-09)

Compared with the supplied frames around 00:44 and 00:52–00:56:
- Admin data tables now use a bounded horizontal scroll area on narrow mobile panes with touch scrolling. This matches the reference's horizontally clipped columns and visible horizontal scrollbar without forcing every column to compress into unreadable widths.
- The virtual speaking-account creation form now stacks the name and status fields vertically, presents a circular neutral avatar placeholder beside the existing image-file picker, and stacks room, color, country, and IP fields. Existing input IDs and save/upload handlers are preserved.
- The virtual-account table remains horizontally scrollable and keeps all existing columns and row actions.

No new account fields, API calls, permissions, or persistence behavior were introduced in this presentation pass. The avatar is a visual placeholder only; the existing file input remains the actual upload control.


### Follow-up — rank permission presentation (2026-12-09)

The reference frame around 00:48 shows rank permissions as compact blue text labels with native checkboxes, grouped in a narrow vertically scrolling form. The current editor's permission keys and checkboxes are retained, but each permission label and group heading now uses the reference blue treatment and tighter spacing.

The reference also displays numeric quotas (for example, advertisements, maximum fixed rooms, and gifts). The current rank-permission API/catalog does not expose matching quota fields in the editor. These are recorded as an unresolved functional/data-model gap and have not been fabricated as decorative inputs. They require a separate source/API investigation after the visual-only pass.


### Follow-up — ban allowlists and site-settings layout (2026-12-09)

Compared with the reference frames around 00:46 and 00:58:
- The browser and operating-system allowlists now use blue section headings, a full-width “allow all” row, compact two-column checkbox lists, and a green save action. Existing `data-client-*` hooks and `saveAdminClientAccess()` request contract remain unchanged; each group save uses the existing endpoint.
- VPN remains explicitly “غير مثبت”; no unsupported detection or enforcement was added.
- Site settings now have a dedicated scoped vertical-form container. Existing setting IDs, values, event handlers, API payload, and persistence behavior are unchanged. The narrow field stack and blue subsection headings are scoped to this settings form to avoid global label/table side effects.
- These changes are presentation-only; no device/IP/country ban records or guessed retention/expiry semantics were introduced.


## Member-card «كشف النكات» — implementation boundary (2026-12-09)

The uploaded reference video shows the «كشف النكات» action on a member card, but does not activate it or show its result. The public comparison page at https://iraq2.net/ exposes a table with the columns: name, type, status, rank, match reason, source, IP, fingerprint, and device. This confirms that the feature is an account-correlation panel, not a display-name-change history and not the existing IP viewer.

The matching algorithm, signal weighting, source provenance, owner/staff visibility rules, and retention/deletion semantics are not exposed by the page. Therefore PR #37 deliberately does not add device fingerprinting, raw-IP correlation, or a fabricated matching result. The existing IP inspection remains a separate «عرض IP» action. «كشف النكات» stays recorded as a missing control until a click-through reference or documented matching contract is available.


## Follow-up — member-card «أدوات أخرى» form (2026-12-09)

A full-resolution frame at approximately 00:87 shows the expanded administrative member editor with these controls: «الزخرفة» and «تغيير», «اللايكات» and «حفظ», «الحالة» and «حفظ», «المجموعة» with a ranked group selector, «المدة بالأيام», «الغرفة» with a room selector, «كلمة المرور (اختياري)», and «نقل».

PR #37 now exposes a red «أدوات إدارية» button on the member card; pressing it opens the collapsed form panel titled «أدوات أخرى». The inline status field is permission-gated by member_status_manage, limited to 100 characters, and uses the existing protected POST /api/admin/profile/status route. Existing decoration, likes, rank assignment, duration, room move, and optional room password handlers are retained. Group options now display their configured numeric level and room options display their room ID to match the reference labels. The root and served public/index.html entrypoints are kept identical.


## Follow-up — wall mute is a separate control (2026-12-09)

Comparable Sahr0/TigerHost pages list «اسكات» and «اسكات الحائط» as separate actions and expose a separate «مدة الإسكات» dialog. Rimaz's member-card source had two labels wired to the same room-mute handler (`modUser('mute')`), so the duplicate «إسكات ح» entry has been removed rather than pretending it mutes wall posts. A real wall-mute feature still needs the verified duration units/options, persistence/expiry behavior, and server-side enforcement on wall-post creation; it remains an explicit gap until those rules are confirmed.


## Follow-up — member-card banner action (2026-12-09)

The uploaded video shows a «البنر» action on the member card. The external permissions page at https://www.iraq6.com/subs.html lists «إعطاء بنر للأعضاء» separately from rank-banner management. Rimaz's existing chat_banners_manage control manages rank banners, while personal_banner manages the signed-in account's own banner; neither is a verified implementation of assigning a banner to a target member. The target-banner source, picker/upload flow, authorization scope, and removal behavior remain unverified, so the member-card «البنر» action stays recorded as missing rather than being wired to the wrong banner manager.


## Follow-up — rank metadata moved into the reference permissions surface (2026-12-09)

The video frame around 00:50 shows the selected rank's order, group name and icon directly above its permission controls. PR #37 already supported editing those three metadata fields in the separate rank-management screen, but the «الصلاحيات» screen did not expose them alongside the permission matrix. The rank-permissions screen now includes the same three owner-only fields and saves through the existing protected `/api/admin/ranks/:id` route; after saving it returns to the permissions screen. No rank IDs are deleted or recreated, preserving existing assignments and rank-protection behavior. Numeric quotas (expulsions, announcements, maximum fixed rooms, and gifts) remain a separate data-model/enforcement gap and were not represented as inert inputs.


## Follow-up — numeric quotas and site-setting parity (2026-12-09)

The earlier note that numeric quotas were still a gap is superseded by the implementation on this branch. The rank-permissions editor now exposes the four video fields («الطرد», «الإعلانات», «أقصى حد للغرف الثابتة», «الهدايا») and persists them in each rank definition. Server enforcement is wired to chat-wide `global-kick`, admin announcement publication, both gift-send paths, and room pin/create operations. Daily usage is per acting account and resets at the Asia/Baghdad calendar-day boundary; the fixed-room cap counts active rooms attributed to the administrator who pinned them. Existing rank definitions without quota fields receive the reference sample value 1000 for each field; existing valid configured values are preserved. Owner actions bypass rank quotas. Every quota reservation is committed with the action's persistence transaction and rolled back on failure.

The «إدارة الموقع» screen already contained the nine like-threshold controls and server-side enforcement. Its missing-key defaults now match the reference frames: profile/name/status 100, private chat 2000, avatar 10, room microphone 5000, notifications 7000, private media 90000, room messages 8, wall posts 10, wall media 500. Explicit values already stored in `siteSettings.likeThresholds` are not overwritten. The reference's daily-message interval 5 minutes, wall-post interval 0, guest entry and registration switches were already represented.

The arbitrary «JavaScript السكربت» field shown as programmer-only in the reference was not added: accepting executable administrator-supplied JavaScript would create a stored-XSS/code-execution path. It remains a deliberate security difference, not a missing ordinary setting.


## Follow-up — full/locked room access permission (2026-12-09)

The reference checkbox «الغرف الممتلئة والمغلقة» is now a distinct rank capability, `room_access_restricted`. It bypasses only the room password and room-capacity checks during Socket.IO room entry. Global bans, room bans, disabled voice-room module checks, and per-room like thresholds remain enforced. The capability is included in permission schema version 17, exposed in the rank editor, and covered by room-membership regression tests. It is not granted to lower ranks by default; the owner can enable it on the intended rank.


## Follow-up — member-card actions and authorization (2026-12-09)

- The member-card «كشف النكات» button now calls a dedicated server route and is gated by `member_nicknames_view`. It lists accounts that used the same random browser-profile token; it does not claim a shared physical device or person. The token is hashed before persistence, hidden/ghost sessions are withheld from ordinary staff, and higher-ranked/owner targets remain protected.
- The login screen discloses the browser-scoped identifier and its limitation. A shared browser may be used by multiple people; clearing browser storage or switching browsers breaks continuity.
- The member-card «البنر» action is now connected to the existing rank-and-gift dialog and is gated by `rank_assign`.
- Corrected the member wall-delete action in both profile layouts: it now requires `wall_delete_user`, not `panel_access`. Opening the administration panel alone no longer exposes the delete action.
- Member-point editing now has its own `member_points_manage` capability across the permission catalog, rank editor, admin-data target projection, UI and API route. `panel_access` alone no longer authorizes point changes; the owner UI bypass remains unconditional.
- Admin API authorization now uses a dedicated route-permission map. Rank-list, smiley-integrity and member-preference endpoints accept their actual capabilities; unknown routes and unknown action fields fail closed instead of inheriting `panel_access`.
- Nickname-reveal requests now write a bounded, privacy-minimized audit record (actor, target, time and result counts only). The dedicated `member_nicknames_log_clear` action clears only that log, uses transactional persistence with rollback on failure, and leaves login history untouched.
- The admin-data target projection now includes all member-action permissions, including nickname reveal, reconnect, account lock and password reset, so a role with only one of those actions can still receive the safe member list needed to act.
- Added route, login-audit, permission-editor, privacy-projection and UI regression tests. Root `index.html` and `public/index.html` remain byte-identical.
- Still not implemented: the separate maintenance «مسح سجل كشف النكات» log, and the advanced device/IP/country restriction table. These remain separate from login history and browser-token correlation.

## Follow-up — maintenance screen reference-order presentation (2026-12-09)

The «إضافات» maintenance pane was compared against the direct frame audit around 00:78. Its prior presentation grouped controls into multiple descriptive cards and placed the database diagnostics near the beginning, which did not follow the reference's compact vertical sequence.

A presentation-only update now builds a dedicated maintenance sequence from already-existing, permission-gated controls in this order:
1. Login history.
2. Filter management / filter deletion.
3. Nickname-reveal audit-log clearing.
4. Wall management / wall-post deletion.
5. Banner management.
6. Existing backup and restore panel.
7. Repeat-count setting.
8. Site/radio settings shortcut.
9. Read-only database-state diagnostics.

Non-reference shortcuts (member navigation, audit-log tools, and other retained Rimaz utilities) are kept in a separate «أدوات إدارية إضافية» section so they do not masquerade as controls shown in the recording. No missing reference control was represented by an inert button or fabricated input. In particular, status-history deletion, private-file purge, process restart, wall pinning, membership pinning, and the advanced device/IP/country restriction registry remain unimplemented until their target data and operation semantics are proven.

The layout uses a scoped white, compact vertical surface with blue section headings and full-width action controls. Existing handlers, API routes, permission checks, persistence behavior, and backup safety flows are reused unchanged. Root `index.html` and `public/index.html` were synchronized byte-for-byte. A regression test locks the maintenance sequence and verifies that extra tools remain separately rendered.

This is a structural visual alignment pass, not a claim of pixel-perfect rendering. The PR's Node.js verification and project-validation workflows must pass before the change is considered validated. No merge, production deployment, restart, or data mutation was performed.

## Follow-up — reconnect and membership pin scope (2026-12-09)

Source inspection of the current branch establishes that the existing «إعادة اتصال العضو» control is a **member-card action**, not the maintenance-panel «إعادة الاتصال» shown in the reference. Its route is `POST /api/admin/member-reconnect/:name`, guarded by `member_reconnect`, target existence checks, owner protection and higher-rank protection. It sends `admin-force-reconnect` to every currently connected socket belonging to that named account. The browser listener disconnects and reconnects that same Socket.IO client after 250 ms; it does not restart the server, reconnect every visitor, or repair the whole chat service. The member-card UI only offers it for an online, non-owner target. Therefore the reference maintenance action remains **unmapped**: its target scope and intended effect are not demonstrated, and reusing this member-only endpoint would be a false match.

The «تثبيت العضويات» reference control is also still missing. The inspected subscription model supports plans, assignment/renewal, cancellation, expiry, history and VIP linkage; it has no membership-pin field or pin/unpin route. The room administration model's `pinned`/`pinnedBy` fields apply only to rooms and must not be reused for subscriptions or memberships. The word «العضويات» alone does not establish whether the reference pins a member's subscription row, a member account in a list, or a membership plan. Do not add a boolean or UI action until that target and the pin's display/expiry/authorization semantics are established.

The separate subscription table is real and already exposes member, decoration, duration and remaining-days data. That does not prove that the maintenance «تثبيت العضويات» control is a subscription pin operation.

## Follow-up — bot execution and radio setting location (2026-12-09)

The current branch has a real built-in bot subsystem, but it is not a one-click maintenance «تشغيل البوت» action. The admin bot panel saves independent enable/settings flags for welcome, anti-spam, games, statistics and authorized admin commands through `GET/PUT /api/admin/bots`. The command handler runs supported slash/bang commands when users send them in a room (help, dice, coin, random number, account/online/site statistics, and permission-gated room announcements). The anti-spam feature is also part of the chat message policy. There is no separate maintenance endpoint or UI handler that manually launches/restarts a bot process. Therefore the reference «تشغيل بوت» remains **unmapped**; do not label the existing settings-save action as a manual run operation.

The radio URL is already a validated site setting, not a missing capability: `radioStationUrl` accepts only a valid HTTP(S) URL without embedded credentials, is saved transactionally under `siteSettings`, emitted to clients through `site-settings-changed`, and used by the in-chat audio player. Its admin editing location is currently «إدارة الموقع» rather than the maintenance quick field shown in the reference. This is a **placement/workflow mismatch**, not a missing radio backend. Do not add a second independent radio URL store; if visual parity requires a maintenance shortcut, it should edit the same canonical site setting.



## PR #37 source recheck against the uploaded video — 2026-12-10

This addendum is based on reopening the exact uploaded 117.7-second MP4 and inspecting the current PR #37 head source, not the default branch or earlier summary notes. It supersedes earlier status statements in this document wherever later PR commits have since implemented the listed controls.

### Exact current-source corrections

- **Rank metadata and numeric quotas are present in the current PR source.** `adminRankPermissionEditor()` now shows the selected rank's order, group name and icon, plus four numeric fields: `kickDaily`, `announcementsDaily`, `fixedRooms`, and `giftsDaily`. `saveRankDefinition()` persists them through `PUT /api/admin/ranks/:id`; the route validates all four fields. The current visual mismatch is that the quotas are grouped inside the rank-metadata card above the permission list, while the video interleaves quota controls with the flat permission rows. The current editor also uses category cards, select-all controls and an account-specific override panel not visible in the captured reference. It has no rank-delete control: `rank-permission-routes.js` accepts only the seven fixed rank IDs and exposes no delete-rank endpoint.
- **Browser/OS allowlists are present.** `adminClientAccessPanel()` renders allow-all plus per-item browser and operating-system checkboxes, each group with a save button; `saveAdminClientAccess()` writes the existing server-enforced `/api/admin/client-access` setting. The reference's separate device/IP/country restriction table (member, device, IP, reason, expiry) remains absent. The current VPN block is a status label reading «غير مثبت», not the blue «حظر VPN» button shown in the video. The access panel is rendered after the current moderation controls, unlike the order visible in the reference.
- **The current filter has real separate allowed, blocked and monitored lists.** `adminFilterEditor()` exposes one phrase field, three add actions and a classification/phrase/delete table. The route persists `allowedWords`, `blockedWords`, `monitoredWords`, and a separate monitor log. All are currently guarded by the single `chat_filter_manage` capability; there is no separate permission key for the reference's «فلتر المراقبة» toggle. The uploaded video shows the filter navigation item but does not open this page, so its visual parity cannot be certified from this recording.
- **The shortcut editor exists and is connected.** `adminShortcuts()` has a title field, decoration/text field, add/edit/cancel actions, and a table with edit/delete controls. The video shows the «الاختصارات» navigation item but not its inner page; no visual-match claim is supported by the recording.
- **Room table structure is implemented.** The current table has the reference's three columns «الغرفة»، «صاحب الغرفة»، «إعدادات» and a «الصورة» sub-section with preview/change/delete. Existing lock, edit, pin and delete actions are retained in a secondary action area. The current page also includes a create-room form and additional row controls that are not visible in the captured reference frame; their placement remains a visual difference to review without removing existing capabilities.
- **Subscriptions have the reference's core table fields.** The current table shows subscription, member, decoration, duration and remaining days, plus an action column. The current page also renders plan creation/edit/delete and grant/renew forms before the table; those forms are not visible in the captured 00:54 frame. The sixth/rightmost reference column is clipped in the video and should not be guessed.
- **Messages use the reference's shared composer and table.** The current page has title and message fields, separate welcome/daily add buttons, and the three-column classification/title/message table. It additionally exposes save, per-row enable/disable/delete, and a daily-message interval card. The interval is also exposed in Site settings; the duplicate placement is a visual/workflow difference to resolve without creating a second stored setting.
- **Site settings retain the nine like thresholds, daily-message interval, wall-post interval, guest/registration switches, colors, SEO fields, radio URL and image assets.** The current UI has no domain selector. The arbitrary JavaScript textarea shown in the reference is intentionally excluded because executing administrator-supplied JavaScript would create a stored-XSS/code-execution path. This is a deliberate security difference, not an ordinary omitted field.
- **Add-ons are not visually identical yet.** The gift-icon catalog is a separate image grid with per-item delete and an add control. The rank-art library currently renders saved artwork as vertical rows rather than the reference's compact icon grid with an adjacent plus control. The smiley grid now has numeric order and delete controls, but also adds name/shortcut fields and per-item save buttons not visible in the sampled frame. The reference's upper icon-group heading is low-resolution; it appears to describe rank/super icons and should not be renamed from inference alone.
- **Maintenance sequence is only partly mapped.** Current PR source includes login-history deletion, filter deletion, nickname-reveal-log clearing, wall controls, banner-management access, backup/restore, repeat-count setting, site/radio settings access and database diagnostics. The following reference controls remain distinct and absent or unmapped: member-status-history deletion (the current admin operation log is a different dataset), private-file purge, process/container restart, wall pinning, membership pinning, and global reconnect. The existing member-specific reconnect action is not the maintenance-wide reconnect. Radio URL editing currently lives in Site settings rather than inline in Maintenance. The reference database table's ID/database/state row layout differs from the current snapshot list/health presentation.
- **Member card and «أدوات أخرى» are only partially matched.** The video shows the card action set and an expanded form with decoration/change, likes/save, status/save, group, duration-in-days, room, optional password and move. The current source has the corresponding core member tools, but adds fields/actions (including points and decoration picker) and uses different labels/order for rank/group and room. The video does not open the «كشف النكات» or banner actions, so their result/behavior cannot be certified from this recording even though current PR code has handlers for them.

### Priority comparison matrix for the next visual pass

| Section | Current PR #37 classification | Confirmed remaining difference |
|---|---|---|
| السجل | Core table matched | Verify data/retention and exact column sizing |
| الحالات | Core table matched; event coverage partial | Current admin audit log is not proven to contain every legacy event type |
| الأعضاء | Reference content unavailable | The captured page is blank; do not infer hidden controls |
| الوهمي الناطق | Core workflow present | Compare extra field, exact form order and table row actions |
| الحظر | Partial | Device/IP/country registry missing; VPN control presentation and section order differ |
| الصلاحيات | Partial | Flat ordering, inline quota placement, missing rank-delete control, and one-to-one permission-key mapping remain |
| الفلتر | Implemented, visual reference unavailable | No inner filter page appears in the video; monitor permission is not separate |
| الغرف | Core table matched | Create form and retained secondary actions differ from the visible table-only frame |
| الاختصارات | Implemented, visual reference unavailable | Inner page is not shown in the video |
| الاشتراكات | Core table matched | Plan/grant forms precede table; rightmost reference column is unreadable |
| الرسائل | Core composer/table matched | Extra save/row actions and duplicate daily interval placement |
| إدارة الموقع | Partial | Domain selector absent; arbitrary JavaScript intentionally excluded |
| إضافات | Partial | Rank-art grid layout and smiley controls differ |
| الصيانة | Partial | Status-history, private-file purge, process restart, wall/member pin and global reconnect remain absent/unmapped |
| بطاقة العضو وأدوات أخرى | Partial | Action order, extra controls, field labels and field order differ; unopened actions remain unverified |

### Scope and safety boundary

This was a read-only comparison of the supplied recording and PR #37 source. No application source, route, database, permission behavior, deployment or production data was changed in this recheck. Do not add inert buttons or guessed inputs to make a screenshot look complete. Complete the visual inventory first, then implement only controls whose target, data model, authorization and behavior are supported by the reference and current application contracts.


## Implementation update — rank permissions visual parity (2026-12-10)

Reopened the supplied MP4 at the rank-permissions screen (approximately 00:50) and compared it with the current PR #37 implementation. The reference shows one continuous, flat sequence of blue-labelled permission rows with adjacent enable checkboxes; numeric rank limits appear inline among those rows rather than in a separate quota card.

Implemented on the PR branch:
- Replaced the category-card rendering with a single flat permission sequence, prioritizing the controls visible in the reference (wall deletion, notifications, nickname change/reveal, ban, announcements, private chat, room move/edit/create, membership, mute, likes, filter, subscriptions, shortcuts, and chat messages).
- Moved the existing four numeric controls into the permission sequence: daily kick quota, daily announcements quota, concurrent fixed-room limit, and daily gift quota. The same existing input IDs and `saveRankDefinition()` persistence path are retained.
- Kept all permission catalogue entries reachable exactly once; the existing account-specific permission override editor, rank selection, metadata fields, select-all controls, and save actions remain available.
- Did not add a rank-delete button: the server model intentionally supports seven fixed rank IDs and has no delete-rank contract.
- Kept `index.html` and `public/index.html` byte-identical and added a regression test for the flat renderer and inline quota fields.

This is a visual-layout change only; it does not alter the permission catalogue, rank IDs, quota enforcement, authorization routes, or persisted data. CI is running on the resulting PR head and must pass before this change is considered validated.


## Implementation update — subscriptions screen ordering (2026-12-10)

Reopened the supplied video around 00:54–00:55. The visible subscriptions page opens directly on the subscription table, with columns for subscription, member, decoration, duration, and remaining days (the rightmost column is clipped and remains unconfirmed).

PR #37 now renders the existing subscription table first, followed by the existing plan-management and grant/renew forms. All actions, diagnostics, fields, API calls, and authorization checks are retained; only the order of the existing sections changed. A regression test asserts the table precedes the plan and grant forms and preserves the five readable reference columns.


## Implementation update — messages editor and single interval setting (2026-12-10)

Reopened the supplied video around 00:56. The visible message editor contains the title field, message field, separate green welcome-message and red daily-message add buttons, and the three-column table (classification, title, message). No daily interval field is visible in this screen.

PR #37 now removes the duplicate daily-interval control from the Messages screen. The interval remains editable in Site settings, which is already the canonical persisted value (db.siteSettings.dailyMessageIntervalMinutes). Saving welcome/daily message records now omits that interval field; the existing route preserves the stored setting when the field is omitted. This also prevents a stale Messages screen from overwriting a newer Site settings value. All message add/edit/delete/toggle/save behavior and the server-side interval validation remain intact. Added regression assertions for the reference composer, table, and single interval setting.


## Implementation update — Ban and Rooms section ordering (2026-12-10)

Continued the visual pass using the recorded reference observations already preserved in this audit. The original MP4 binary itself is not currently available to reopen from the active conversation or Library search, so this pass does not claim a fresh frame-by-frame reinspection; it is limited to the specific structures documented in the source audit.

- **الحظر:** moved the existing browser and operating-system allowlist panel to the top of the section, before account-wide and room-level kick/ban/mute lists. The same /api/admin/client-access data, save handler, permission gate, and server enforcement remain in use. The VPN status remains «غير مثبت»; no fake VPN button or detector was introduced. The separate device/IP/country restriction table remains missing because the recorded columns do not establish whether its rows represent bans, allowlist entries, registrations, or temporary restrictions, nor their expiry semantics.
- **الغرف:** moved the existing «الغرف الحالية» three-column table ahead of the «إنشاء غرفة» form, matching the reference's table-first presentation. Room creation remains available after the table with all existing fields and permission checks. Per-room image change/delete and the existing lock/edit/pin/delete controls remain intact.

Added regression tests to assert both section orders and the continued presence of the existing handlers. No route, permission contract, database schema, room data, deployment, or production state was changed.


## Member-card visual parity — direct MP4 reinspection (2026-12-10)

Reopened the original recording and inspected the member card at approximately 01:26. The visible layout has the profile actions (private conversation, notification, likes) above a three-column administrative grid. The grid order, read right-to-left, is:
- Row 2: delete photo, reveal nicknames, send gift.
- Row 3: kick, kick from room, banner.
- Row 4: ban, mute, ignore.
A full-width «أدوات إدارية» control follows the three rows.

PR #37 was updated to match that order. The ignore action is no longer duplicated in the ordinary profile-action row for staff; ordinary non-staff profiles retain their existing ignore button. The additional wall-delete, unban/unmute, reset-likes, VIP, color, private-chat/notification preferences, IP, account-lock and reconnect actions remain available inside the collapsed administrative tools panel. Their existing permission checks and handlers are retained. No endpoint, permission contract, moderation semantics or stored data was changed.


## Full MP4 reinspection — extensions, maintenance and member-card boundaries (2026-12-10)

The supplied recording was inspected directly at the visible section transitions and action screens. These are source observations, not inferred behavior:

### Extensions screen (approximately 01:04–01:18)
- The recording shows a single vertically scrolling Extensions screen with separate icon groups (rank/super icons and gift icons), followed by «الابتسامات».
- The smiley group is displayed as a compact two-column grid. Each visible item has an image, a numeric input, and a red delete control. A plus control appears beside each group heading.
- The recording does not show what happens after pressing a plus control, changing a numeric value, or deleting an item. Therefore the numeric field's exact semantic meaning and save timing remain unconfirmed.
- Current PR #37 renders the rank-art and gift catalog managers on separate sub-tabs/navigation actions and renders the smiley editor with additional name/shortcut/order/save controls and an integrity-check card. This is not yet a one-to-one visual match to the single-page reference. Do not remove those additional editing capabilities; consolidate/reorder only after preserving each current handler and identifying the numeric field's actual persisted meaning.

### Maintenance screen (approximately 01:18–01:24)
The reference visibly lists these distinct controls in order:
1. حذف سجل الدخول
2. حذف سجل الحالات
3. حذف الفلتر
4. مسح سجل كشف الأسماء
5. حذف ملفات الخاص
6. حذف الحائط
7. إعادة تشغيل الدردشة
8. تثبيت الحائط
9. تثبيت العضويات
10. إعادة الاتصال
11. إضافة بنر
12. إنشاء نسخة احتياطية
13. استعادة آخر نسخة احتياطية
14. عدد مرات التكرار with an adjacent numeric input and «تعديل»
15. رابط الإذاعة with an adjacent URL input and link action
16. قواعد البيانات with an ID/database/state table and per-row delete/add controls.

Current PR #37 has existing controls for login-history deletion, filter rules and monitor log, nickname-reveal log, wall-post deletion, banner management, backup/restore, repeat-count setting, radio/site settings, and read-only database health. It does **not** establish equivalent contracts for state-history deletion, private-file purge, chat restart, wall pinning, membership pinning, global reconnect, or the reference database-row add/delete actions. The admin audit log is not assumed to be the reference state log; member-specific reconnect is not assumed to be global reconnect. These remain missing/unmapped rather than being represented by guessed destructive actions.

### Member card / profile settings boundary (approximately 01:26–01:34)
- The member card at approximately 01:26 confirms the four visible rows documented above and the full-width «أدوات إدارية» button.
- The recording does not open «أدوات إدارية». Its expanded contents and field behavior therefore remain unverified.
- The panel visible around 01:28–01:32 is the account's own «الإعدادات» screen (decoration/profile tabs, name/status/colors, save, font size, avatar controls, private-chat/notification toggles, announcement, room management, password change, control panel and logout). It is not evidence of the hidden member-specific «أدوات أخرى» panel.
- Accordingly, the current member-specific «أدوات أخرى» fields remain a partial implementation whose exact order/semantics are not certified by this recording.

### PR #37 implementation and validation
- Member-card action rows were reordered to match the visible video. Existing extra actions were retained inside the collapsed administrative tools panel; the ordinary member profile keeps its ignore action, while staff sees it in the reference action grid without duplication.
- Added a regression test for the exact row order and retained secondary handlers.
- Latest PR head: `66da3d1a604996378f17e8f705c1ca1d171eb865`.
- Node.js verification: success. Validate Rimaz Project: success, including dependency-tree verification, production dependency audit, JavaScript syntax, regression tests, Docker build, and HTTP/Socket.IO smoke test.
- `index.html` and `public/index.html` are byte-identical. PR remains open and Draft; no merge, production deployment, or production-data change occurred.


## Supplementary web research — likely related TigerHost chat template (2026-12-10)

The original MP4 remains the controlling reference. A supplementary public page at `https://sahr0.com/jmr` carries a TigerHost copyright footer and exposes a member-card/action inventory and member-tools field labels resembling the supplied recording. The relationship between that public `sahr0.com` instance and the `sahr.gq` domain visible in the video is plausible but not independently proven; treat this only as a related-template cross-check, not as proof of the exact target behavior.

The related page lists additional member actions not visible in the sampled MP4 frame: «ترقية مراقب»، «باند مؤقت»، «إسكات الحائط»، «الإطار»، «بنر الحالة»، «الغلاف»، and «إلغاء التجاهل». The current PR source has no matching UI labels for these exact actions. They are now added to the candidate inventory, but must not be implemented by guessing the meaning, duration, target scope, or authorization contract from the labels alone.

The same related page exposes this member-tools field sequence: decoration/change, likes/save, status/save, points/save, group search/select, duration in days/save, room select, optional room password, and move. PR #37 has most of these capabilities but its current field order/search placement differs. Since the supplied MP4 does not open the member-card «أدوات إدارية» control, this external sequence is a useful next verification target, not a video-confirmed requirement.

A 2024 Chat 4G blog index also lists separate guides for the Chat Jawal admin sections «الحالات»، «السجل»، «الأعضاء»، «الحظر»، «الصلاحيات» and «الفلتر». The article pages could not be opened reliably in this research pass, so only their existence/titles are recorded; no hidden behavior is inferred from search snippets. TigerHost's current public site describes multiple chat-script versions and control-panel updates, but does not document the specific legacy buttons listed above.

Sources reviewed:
- `https://sahr0.com/jmr` — related public chat instance; visible action and member-tools labels.
- `https://chat.4gnews.com/search` — index of 2024 Chat Jawal admin-section guides; article details unavailable in this pass.
- `https://tiger-host.com/` — current provider overview; general product context only.

No application code or permission behavior was changed as a result of this supplementary research.


## Source-contract verification pass — extensions and maintenance (2026-12-10)

### Smileys: the numeric field has a real persisted meaning in Rimaz
The current smiley editor's numeric field is explicitly `sortOrder`, not an arbitrary counter:
- `GET /api/chat-tools` returns each smiley's `sortOrder`, using its array position as a legacy fallback, then sorts the returned list by that value.
- `PUT /api/admin/chat-tools` validates each order as an integer from 1 to 10,000, persists it with the smiley record, and sorts the stored list.
- The editor's two-column grid is already enforced in the stylesheet at both narrow and wide viewport breakpoints.
- The per-item delete and save controls remain tied to the existing `smileys_manage` permission and API validation.

This proves what the numeric field does in Rimaz. It does **not** prove that the unlabeled/partially visible numeric field in the reference video uses the same semantics. Keep the current explicit «الترتيب» label until a legible frame or interaction proves otherwise.

### Gift and rank artwork: current source comparison
- The current `adminTab('smileys')` branch already composes the existing panels in one continuous vertical Extensions view, in this order: rank/super artwork (`adminRankArtManager()`), gift catalog (`adminGiftCatalogManager(d)`), then smileys (`adminSmileys(d)`), followed by the maintenance sequence.
- The rank and gift managers remain independently reachable through their existing `roles` and `gifts` navigation aliases. They are not duplicated in the Extensions renderer; the same panel functions and mutation handlers are reused.
- The gift panel retains fixed gift icons, animated GIF gifts, gifted-item removal, and the independent VIP gift/library controls. VIP remains a special gift capability and is not treated as a subscription/rank plan.
- Rank artwork continues to use `rank_art_manage` for library upload/delete and `member_decoration_manage` for member decoration. Gift actions retain their existing separate permissions and endpoints.
- The smiley numeric input is `sortOrder` in Rimaz (validated and persisted by the existing API). The video does not prove the legacy numeric field's meaning, so the explicit «الترتيب» label and existing save behavior are retained rather than guessing.
- The CSS previously switched the smiley grid to three columns at viewport widths of 520px and above, despite the reference audit recording a compact two-column grid. PR #37 now keeps two columns at every viewport width. The advanced shortcut editor remains available inside each tile without duplicating or removing its existing controls.

### Maintenance: route behavior verified; several reference actions remain unmapped
- Login-history deletion uses `DELETE /api/admin/login-history`, is limited to owner/site-admin, rechecks authorization inside the persistence transaction, and rolls back to the previous collection if saving fails.
- «حذف الفلتر» uses `DELETE /api/admin/chat-filter`; it disables the filter and clears blocked, allowed, and monitored rule lists while deliberately retaining the monitor log. Clearing the monitor log is a separate endpoint and operation.
- Wall controls currently implement stop, restart, clear, and delete-user. The wall restart is only a wall feature toggle, not a whole-chat/service restart.
- The current database status panel is read-only; no database-row add/delete endpoint is established by the reviewed admin route inventory.
- Private conversation records and media are separate concerns. The private-message hide flow removes a specific conversation and deletes media only after reference checking; it is not evidence for a global private-files purge.
- No global chat restart, wall pinning, membership pinning, or global reconnect route was found in the reviewed admin route inventory. These remain intentionally unimplemented pending exact semantics and safe service contracts.

### Latest validation checkpoint
- PR #37 head at this checkpoint: `32f40100ed7cc28c03e6d4122534f213104e6d51`.
- Node.js verification and Validate Rimaz Project both completed successfully on that exact head.
- Validate included dependency-tree verification, production vulnerability audit, JavaScript syntax, regression tests, production container build, and HTTP/Socket.IO smoke test.
- Root and public entry HTML files remain byte-identical.
- PR #37 remains open and Draft. No merge, production deployment, or production data mutation occurred.


## PR #37 visual parity follow-up — 2026-12-10 (latest head check)

- Re-read the exact PR head `57956cb3e36ccf677cec67e342e021ef323cc464` and compared its current Extensions renderer with the source observations above. The older statement that rank-art and gift managers were separate from the single Extensions screen was stale: the current `smileys` page already composes all three managers in reference order. The same existing panel functions are reused by the dedicated `roles`/`gifts` navigation aliases.
- Corrected the smiley grid's desktop breakpoint from three columns to two, preserving the compact two-column layout at both narrow and wide widths.
- Added a regression assertion that the grid remains two columns and does not switch to three columns at 520px.
- Synchronized `index.html` and `public/index.html`; their fetched contents and blob SHA are identical.
- Latest commit after these changes: `5437c2de9b3b771a4d9e7b23604a0b74558f4d16`.
- GitHub reports no workflow runs or combined status checks for this new API-created commit yet. Do not treat the new CSS/test change as CI-validated until the checks run on this exact head.
- No maintenance endpoints, permission contracts, database behavior, deployment, or production data were changed.


## Complete supplied-MP4 reinspection — 2026-12-10

The exact uploaded file `SVID_20261206_143509_1.mp4` was reopened from the current conversation and reviewed from 00:00 to 01:57.7, including the chat/room screens before the admin navigation, every visible admin section, the maintenance screen, and the later member-card/profile interactions. This section records only what is legible or demonstrated in that recording.

### Screens before the admin panel

These are visible product screens, not first-level admin tabs:

- **00:03–00:22 — room list and room creation:** the room drawer has a green «غرفة جديدة» button and room rows with image, name/description, and occupancy such as 1/40. The create dialog shows room title, description, welcome message, room-entry likes, password, capacity (visible example 40; placeholder indicates a range), room image upload, color, «تثبيت الغرفة», «تشغيل المايك», and «إنشاء الغرفة (+20)». The recording changes the capacity and color before creating a room.
- **00:27–00:31 — edit existing room:** the dialog repeats the room title, description, welcome message, likes, password, capacity, image and color; it exposes «حفظ التعديلات» and «حذف». The video opens the color picker. These are room-management interactions, not proof of controls in the admin «الغرف» page.
- **00:82–00:84 and 00:91–00:94 — account's own settings:** the settings panel shows decoration/profile tabs, name and status, name/font/background colors, save, font-size selector, avatar change/delete, private-chat and notification toggles, announcement, room management, password change, control-panel access, and logout. This is the account owner's own settings panel; it must not be confused with the member-specific «أدوات أخرى» form.

### Admin navigation and visible page details

At 00:39 the reference is a full-screen two-column administration surface: fixed vertical navigation at left, content at right, blue selected navigation row, and a black «خروج» button. The visible navigation order is: «السجل»، «الحالات»، «الأعضاء»، «الوهمي الناطق»، «الحظر»، «الصلاحيات»، «فلتر»، «الغرف»، «الاختصارات»، «الاشتراكات»، «الرسائل»، «إدارة الموقع»، «إضافات»، «خروج».

- **00:41 — السجل:** search input, «التالي», and a blue-headed table. Legible columns are «الحالة»، «العضو»، «الزخرفة»، «الآي بي».
- **00:42 — الحالات:** «التالي» and a blue-headed event table. Legible columns are «الحالة»، «العضو»، «العضو الثاني»، «الغرفة»; an IP column is partly clipped at the right edge.
- **00:43 — الأعضاء:** the selected content area is blank in the recorded frame. No controls or table can be certified from this video.
- **00:44–00:45 — الوهمي الناطق:** form fields for bot name and status, image selection, room, color and country, one further blank field, and «حفظ». The table headings include image, name, rank, country, room and a partially clipped IP heading.
- **00:46 — الحظر:** a blue «حظر VPN» control with red «(غير مثبت)» status; «المتصفحات المسموح بها» with an allow-all checkbox and individual browser checkboxes; «أنظمة التشغيل المسموح بها» with allow-all and individual OS checkboxes; then an input referring to device number / country / IP and «إضافة». A table begins below, but some right-side headings are clipped. The video does not demonstrate adding or removing a restriction row.
- **00:47–00:50 — الصلاحيات:** selected-rank dropdown, red «حذف» button, «الترتيب», «اسم المجموعة», «الأيقونة», a long vertical permission list with adjacent «تفعيل» checkboxes, four numeric quota fields interleaved with permission rows, and «حفظ». Readable permission labels include «حذف الحائط»، «التنبيهات»، «تغيير النك»، «تغيير النكات»، «الباند»، «الإعلانات»، «فتح الخاص»، «نقل من الغرفة»، «إدارة الغرف»، «إنشاء الغرف»، «أقصى حد للغرف الثابتة»، «إدارة العضويات»، «إسكات العضو»، «تعديل لايكات العضو»، «الفلتر»، «الاشتراكات»، «الاختصارات»، «رسائل الدردشة»، «فلتر المراقبة»، «تعديل الصلاحيات»، «الهدايا»، «كشف النكات»، «لوحة التحكم»، «الغرف الممتلئة والمغلقة»، «حذف صورة العضو» and «حذف الرسائل العامة». Some lower rows are cut off by the viewport. The video does not show what happens after pressing the rank «حذف» button.
- **00:51 — فلتر:** phrase input; green «إضافة إلى الكلمات المسموحة», red «إضافة إلى الكلمات الممنوعة», blue «إضافة إلى الكلمات المراقبة»; then a list headed «آخر الكلمات الممنوعة» with columns «التصنيف»، «الكلمة»، «حذف». This screen is shown, but the video does not demonstrate each add/delete result.
- **00:52 — الغرف:** table with «الغرفة»، «صاحب الغرفة»، «إعدادات»; each visible row has a «الصورة» area, preview, «تغيير» and «حذف».
- **00:53 — الاختصارات:** shortcut and decoration/text inputs, green «إضافة», and a table with shortcut, decoration and delete columns.
- **00:54–00:55 — الاشتراكات:** table columns readable as subscription, member, decoration, duration and remaining days. A further rightmost column is clipped and is not inferred.
- **00:56–00:57 — الرسائل:** title input, message textarea, green «إضافة إلى رسائل الترحيب», red «إضافة إلى الرسائل اليومية», and table columns «التصنيف»، «العنوان»، «الرسالة».
- **00:58–01:02 — إدارة الموقع:** domain selector (visible value `sahr.gq`), site name, page title, description, keywords, JavaScript textarea labelled for programmers, theme/content/button colors, daily-message interval, room-message likes, wall-post likes, wall-media likes, wall interval, guest-entry and registration checkboxes, the six additional like thresholds, «إعدادات إضافية» and «حفظ». The video shows configured sample values, not universal defaults.
- **01:02–01:18 — إضافات:** site logo upload, site banner upload, default user image upload, default room image upload; rank/super artwork grid with plus and per-item delete controls; gift-icon grid with plus and per-item delete; then a two-column smiley list with icon, numeric field and delete control, plus an add control. The recording edits a smiley numeric value but does not show the save/result, so its meaning is not established by the video.
- **01:18–01:22 — maintenance inside إضافات:** controls in this order: «حذف سجل الدخول»، «حذف سجل الحالات»، «حذف الفلتر»، «مسح سجل كشف الأسماء»، «حذف ملفات الخاص»، «حذف الحائط»، «إعادة تشغيل الدردشة»، «تثبيت الحائط»، «تثبيت العضويات»، «إعادة الاتصال»، «إضافة بنر»، «إنشاء نسخة احتياطية»، «استعادة آخر نسخة احتياطية», repeat-count input with «تعديل», radio URL input with link action, and «قواعد البيانات» table headed ID/database/state with per-row delete and plus controls. The recording shows the controls and table, not the effect of each destructive or operational action.
- **01:26–01:34 — member card and «أدوات أخرى»:** the card shows avatar, status, country, rank/group, private conversation, notification and likes. The three-column administrative action grid, read right-to-left, is: delete photo / reveal nicknames / send gift; kick / kick from room / banner; ban / mute / ignore. A full-width «أدوات إدارية» button follows. The recording opens it and shows «أدوات أخرى» with decoration/change, likes/save, status/save, group selector, duration in days/save, room selector, optional room password and move. It does not open «كشف النكات» or «البنر» to demonstrate their resulting screens.
- **01:41–01:44 — announcement dialog:** a message textarea, a checkbox labelled «إعلان خاص للسوبر؟» and «إرسال». The video types text but does not show a confirmed server result.
- **01:37–01:57 — room list and return to chat:** the room drawer is reopened; this is not another admin tab.

### Current PR #37 comparison after this reinspection

| Element | Current PR #37 result | Classification |
|---|---|---|
| Full-screen two-column navigation and selected tab | Present | Matched in structure; still needs real-device pixel review |
| السجل and الحالات tables | Present with search/pagination and privacy-gated details | Core structure matched; full legacy event coverage remains unproven |
| الأعضاء page | Video content is blank | Not verifiable |
| الوهمي الناطق | Form and saved-account table exist | Core function present; exact field/table layout still needs visual review |
| الحظر | Browser/OS allowlists exist; VPN is now rendered as a disabled blue «حظر VPN» control with «(غير مثبت)» status | Partial; device/country/IP restriction registry is missing |
| الصلاحيات | Flat permission rows, metadata fields and inline quotas now exist | Partial; the reference's separate «فلتر المراقبة» permission is not in the current permission catalogue, and the visible rank-delete control has no matching fixed-rank deletion contract |
| فلتر | Allow/block/monitor controls and table exist | Core controls present; the video does not show this page's full interaction flow |
| الغرف | Table, image controls and room actions exist | Core structure present; compare row sizing and secondary-action placement |
| الاختصارات | Editor and table exist | Inner-page interaction is not demonstrated in the recording |
| الاشتراكات | Table now precedes plan/grant forms | Five readable columns matched; clipped column unresolved |
| الرسائل | Composer, separate welcome/daily actions and table exist; duplicate interval was removed from this page | Core structure matched |
| إدارة الموقع | Site fields and thresholds exist | Partial; domain selector is absent and administrator-supplied JavaScript remains intentionally excluded for stored-code-execution safety |
| إضافات | Rank art, gift icons and smileys are in one continuous view; smileys use two columns | Core grouping/layout improved; exact numeric field semantics and every add/delete outcome are not demonstrated |
| الصيانة | Existing safe actions and backup/database diagnostics exist | Partial; state-history deletion, private-file purge, full chat restart, wall pin, membership pin, global reconnect and the reference database row add/delete actions remain absent or unmapped |
| بطاقة العضو | Visible action grid order is matched | Matched for the visible grid; unopened «كشف النكات» and «البنر» behavior remains unverified |
| أدوات أخرى | Core fields have been reordered to match the video; points, decoration picker, password reset, room search and other existing actions remain under collapsed «أدوات إضافية» | Core video order matched in source; browser visual acceptance remains pending |

### Changes in this pass

- Reordered the member-specific «أدوات أخرى» form to show decoration, likes, status, group/duration, room/password/move in the order actually visible in the MP4. Extra capabilities were retained inside a collapsed «أدوات إضافية» disclosure; no route, permission, persistence or API behavior was changed.
- Changed the VPN display to the reference-style blue «حظر VPN» button with an explicit disabled state and red «(غير مثبت)» status. No VPN detector or blocking behavior was fabricated.
- Kept root `index.html` and `public/index.html` byte-identical.
- Added regression checks for member-field order, retained extra controls, and the disabled/unverified VPN control.

### Validation and boundary

- PR #37 remains open and Draft.
- Node.js verification passed on code head `1b2a2ba2adbb2df676bcec31b5649b0b1db09df4`.
- Validate Rimaz Project passed on that same code head, including dependency-tree verification, production dependency audit, JavaScript syntax, regression tests, production container build and HTTP/Socket.IO smoke test.
- No merge, deployment, process restart, or production database mutation was performed.
- This audit is not a pixel-perfect acceptance sign-off. Real-device comparison remains necessary, and every control whose result was not shown in the MP4 stays marked unverified rather than being treated as matched.


## Additional visible-action contract check — announcement popup (2026-12-10)

At approximately 01:41 the recording opens a small red-headed «إعلان!» dialog. It contains a message textarea, a checkbox labelled «إعلان خاص للسوبر؟», and «إرسال». Text is entered, but the recording does not show a confirmed send result or identify the exact recipient set.

Current PR #37 exposes `openTimedAnnouncementComposer()` with a textarea and «نشر لمدة 15 دقيقة». Its existing `POST /api/admin/broadcast` route accepts text and duration, enforces `announcement_post` and the rank quota, but does not accept or implement a super-only audience flag. Therefore this action is **partial**, not matched. Do not add a decorative checkbox or guess which ranks/accounts «السوبر» includes. The UI wording, target audience, permission model and persistence/broadcast semantics must be established before a real checkbox is implemented.



## Revalidation and external terminology check — 2026-12-10

- Reopened the exact current PR #37 head `66ec84436f72a9e5286c423736ac5b68ffd898c8`; this supersedes earlier validation notes that referred to `1b2a2ba` or `7854b790`.
- Node.js verification workflow run `48530267697`: completed successfully.
- Validate Rimaz Project workflow run `48530267702`: completed successfully. Dependency-tree verification, production dependency audit, JavaScript syntax, regression tests, production container build, and HTTP/Socket.IO smoke test all passed. The optional release-archive job was skipped.
- The current rank editor places the four quota inputs inline with the permission sequence. The current audit still records two separate parity gaps: the reference's «فلتر المراقبة» permission has no distinct catalogue key (the current filter operations use `chat_filter_manage`), and the reference's rank-delete control has no safe contract because the application has seven fixed rank IDs and no rank-deletion route.
- A fresh public-web terminology check found other Arabic chat subscription pages listing «إرسال إعلان» as a general privilege, but none established the meaning of «إعلان خاص للسوبر؟» or the recipient set. This is not evidence to add a guessed audience checkbox. Sources reviewed: https://www.iraqiachat.net/vip-membership.html and https://www.galychat.com/Sub.html.
- No source-backed definition was found for a separate «فلتر المراقبة» permission or its exact allowed actions. Do not split the existing filter capability until the reference's permission effect is known.
- No application behavior was changed by this revalidation. PR #37 remains Draft; no merge, Deplexo deployment, process restart, or production database mutation occurred.

## Direct frame review — maintenance controls at 00:80 (2026-12-10)

The supplied recording was re-opened and the maintenance panel frame near 00:80 was enlarged for a direct label/state comparison. The visible controls are:

- «إعادة تشغيل الدردشة» — visible action; the frame does not show its result or whether it refreshes clients, reconnects sockets, or restarts a managed service.
- «تثبيت الحائط» — visible with status «مثبت».
- «تثبيت العضويات» — visible with status «غير مثبت».
- «إعادة الاتصال» — visible with status «مفعل».
- «إضافة بنر» — visible with status «مفعل».
- «إنشاء نسخة احتياطي» and «استعادة آخر نسخة احتياطية».
- «عدد مرات التكرار» with a displayed value of 3.
- «إذاعة الراديو» with a URL field and a save action.
- A «قواعد البيانات» table with ID, database date, delete and plus controls; the frame also displays «عدد المستخدمين: 3».

### Exact comparison against current Rimaz source

- Rimaz has an individual-member reconnect operation (permission `member_reconnect` and route `/api/admin/member-reconnect/:name`), but no global reconnect-all operation was found. The video label alone does not establish whether it reconnects every connected client or has a narrower scope.
- No wall-post pin data model/action or membership pin data model/action was found in the current source. These must remain separate from the existing room pinning feature.
- No chat restart operation was found. Do not implement a process restart, client refresh, or socket reconnect under this label until the reference behavior is demonstrated.
- Rimaz has database JSON and full-backup download/restore flows, plus backup snapshot management. The reference's database table «+» action is not yet mapped to a proven create/import/restore action; do not map it to an arbitrary database mutation.
- The displayed repeat value of 3 is a reference sample value only. Rimaz's current anti-spam repeat limit is a separate server-enforced setting (1–20) for repeated public room-message text within a five-second window. This matches the general label but not a proven unit/algorithm equivalence.
- The radio URL is already configurable in Rimaz site settings and enforced as HTTP(S).
- «إضافة بنر» is present in Rimaz as a link to rank chat-banner management, while the video frame does not reveal whether the intended target is a rank banner, a personal member banner, or another banner type. Treat this as partial pending a click/result comparison.

This frame review adds direct evidence for the unresolved controls; it does not authorize speculative endpoints, bulk operations, or process control. No application source behavior was changed by this audit update.


## Implementation update — maintenance radio URL field (2026-12-10)

The reference maintenance screen around 00:80 visibly contains «إذاعة الراديو», a URL field, and a save action. Before this update, Rimaz stored and played the radio URL correctly, but exposed editing only in Site settings; Maintenance linked to Site settings rather than presenting the field beside the reference controls.

PR #37 now renders the existing radio URL inside the Maintenance sequence immediately after the repeat-count control and before the site/database diagnostics. The field loads from the existing public /api/public/settings response, avoiding an extra admin read API. Saving uses the new PUT /api/admin/site-settings/radio endpoint and updates the same radioStationUrl property; no second radio setting or alternate player was introduced.

The dedicated route:
- requires the owner or site_admin permission and rechecks authorization inside the serialized persistence transaction;
- accepts only a string URL, permits an empty value to clear it, and uses the existing HTTP/HTTPS URL normalizer (rejecting unsupported schemes and embedded credentials);
- records the actor and action in the admin audit log;
- rolls back both settings and audit state if persistence fails; and
- emits site-settings-changed so connected clients reload the public setting and player state.

Regression coverage includes valid persistence and public exposure, preservation of unrelated site settings, malformed URL rejection, permission denial/revocation, persistence rollback, maintenance order, and root/public HTML parity.

This is a verified presentation mapping of the reference's visible URL field and save action. It does not implement the unresolved global restart/reconnect, wall pin, membership pin, private-file purge, or database-row controls.


## Visual correction — keep radio URL in Maintenance only (2026-12-10)

A direct enlarged review of reference frames 00:60–00:62 confirms the Site settings page shows the site metadata, colors, intervals, guest/registration switches, and like thresholds; it does not show a radio URL field in the visible settings sequence. Frame 00:80 shows the radio URL input and save button in Maintenance, between repeat count and the database table.

The radio editor has therefore been removed from the Site settings form and its value has been removed from the general Site settings save payload. The stored radioStationUrl property and public player remain unchanged; the general settings route already preserves the existing value when the field is omitted. A regression test now verifies that saving unrelated site settings cannot clear or overwrite the Maintenance-managed radio URL.

The same pass removed an accidental duplicate rendering of the audit/status-clear card from the Maintenance extras section. The reference sequence now renders that card once, while genuinely additional tools remain in the extras section.


### Radio row visual refinement

The Maintenance radio editor now uses the reference's single inline row: label, URL input, and compact «ربط» button. The field is no longer repeated in Site settings, and the audit/status-clear card is rendered only once. The row layout and button label are covered by the admin-navigation regression test.


### Repeat-count row visual refinement

The reference maintenance screen shows the repeat count as one compact row with an «تعديل» action, numeric input, and «عدد مرات التكرار» label. The Maintenance card now follows that order and keeps the existing server-backed anti-spam repeatLimit behavior (1–20) unchanged. The regression test verifies the inline layout and the existing bot-settings save path.


## Maintenance banner control — evidence-based mapping (2026-12-10)

The enlarged reference frames show the site identity page's main banner upload (00:76), followed by the Maintenance control «إطفاء بنر» with status «مفعل» (00:78–00:80). Rimaz already stores this exact site-level state as loginBannerEnabled, exposes it through public settings, and has the dedicated PUT /api/admin/site-assets/banner-state route used by the site identity checkbox «تفعيل البنر الرئيسي لصفحة الدخول».

PR #37 now places a Maintenance toggle in the reference position and reuses that existing state and route:
- enabled: button «إطفاء بنر», status «(مفعل)»;
- disabled: button «تشغيل بنر», status «(غير مفعل)»;
- the action requires owner or site_identity_manage permission and updates the existing public login-page hero/banner immediately.

This mapping is grounded in the adjacent site-identity banner upload and the existing one-to-one persisted login-banner switch. It is explicitly not mapped to rank banners or personal member banners. The separate «إضافة بنر» shortcut for chat-rank banner management remains in Maintenance extras, not in the reference banner-toggle position.


## Backup controls and database rows — visual match (2026-12-10)

A direct inspection of frame 00:80 shows the backup area immediately before the repeat-count and radio rows:
- green «إنشاء نسخة احتياطي» action;
- orange «استعادة آخر نسخة احتياطي» action;
- a compact table headed ID, database, state, with each saved row offering a delete control and a plus/restore control.

Rimaz already has a durable managed-snapshot store and routes under /api/admin/backup/snapshots. The maintenance rendering now uses a compact reference mode:
- the green action creates a managed database snapshot using the existing route;
- the orange action opens the existing latest-snapshot preview, never a one-click overwrite;
- each row shows its index/date and size, with restore-preview and delete actions;
- download and refresh remain available in the dedicated Backups page, not as extra buttons in the compact reference row.

Restore still requires site-admin/owner authorization, a valid preview token, the confirmation phrase, and the final confirmation. Snapshot creation/deletion retain the separate backup_manage permission and persistence transaction. The regular Backups page keeps its fuller download controls. The UI regression test covers the compact row, labels, existing routes, and preview-before-restore safety.

The reference's database_state table is therefore mapped to Rimaz's managed database snapshot registry, not to the live database file or arbitrary database rows. No raw database row editing/deletion endpoint was added.

## Implementation update — Extensions screen consolidated to the supplied reference (2026-12-10)

The reference MP4 shows one continuous vertically scrolling Extensions screen: rank/super icon grid, gift icon grid, then the compact two-column smiley editor. The prior PR implementation placed a section-navigation card first and embedded the full animated-gift/VIP assignment manager in the same screen, making it longer and structurally different from the reference.

PR #37 now renders the three reference groups in that exact order using the existing managers:
1. `adminRankArtManager()` — existing rank/super artwork library and its current upload/delete handlers.
2. `adminReferenceGiftIconGrid(d)` — existing static gift-icon catalog and its upload/delete handlers.
3. `adminSmileys(d)` — existing two-column smiley grid, numeric ordering input, delete action, and advanced shortcut editor.

The full animated-GIF catalog, gift assignment/removal, and VIP workflows remain available on the dedicated Gifts page; no capability or handler was removed. This is a presentation consolidation only. Permission gates, API routes, catalog records, and persistence behavior are unchanged. Regression coverage verifies the single continuous sequence and that the full gift manager remains separately available.


## Follow-up — adaptive administration content layout (2026-12-11)

The new 2026-12-06 recording was rechecked at full resolution. At 00:50 the «الصلاحيات» editor shows a rank selector followed by a single-column permission list and inline numeric quota rows. The rank/super icon grid is shown later inside «إضافات» (approximately 01:10), under «أيقونات الرتب والسوبر»; it is a separate artwork library, not the rank selector in «الصلاحيات».

A layout cause was identified in the current branch: the generic admin form grid was forced to three columns at every viewport width, while the rank quota, virtual-account, and site-settings subgrids were independently forced to one column. On a narrow phone content pane this could squeeze rank metadata fields into unusably narrow columns; on a wide desktop pane it left available horizontal space unused.

The layout now uses content-aware auto-fit columns with minimum usable widths. Narrow panes resolve to one column, preserving the phone reference's stacked fields and permission list; wider panes gain additional columns without reducing text size. Permission rows also become a responsive grid only when there is room for more than one readable column. The left navigation width and order are unchanged. No permission keys, rank identifiers, quota values, server routes, or authorization behavior were changed.


The rank/super artwork grid was also aligned to the four-column arrangement visible in the reference's «إضافات» sequence (around 01:10). This is distinct from the «الصلاحيات» editor, which shows a rank dropdown and a flat permission list around 00:50.


## Follow-up — rank lifecycle discrepancy visible in the 00:50 frame (2026-12-11)

The permissions frame shows the selected rank as `[9999] chatmaster` and a red «حذف» control beside the selector. This is stronger evidence than the earlier assumption that the reference uses only the seven fixed Rimaz ranks.

Current PR37 still has a structural limitation: `RANK_PERMISSION_PROFILES` contains exactly seven built-in IDs; the rank-permission API rejects other IDs; startup filters `db.rankDefinitions` to those seven IDs and resets profiles assigned to unknown IDs to `none`. Therefore a UI-only rank grid or an extra dropdown option would be unsafe and would not provide real custom-rank support.

A faithful implementation needs a deliberate data-model migration across rank definitions, member assignments, permission inheritance, rank ordering/higher-rank protection, quotas, rank-art bindings, and deletion. The recording shows the delete control but does not show what happens to members who currently hold the deleted rank. That destructive outcome remains unconfirmed; do not implement deletion or silently reset member ranks until the intended behavior is established.

## Corrective follow-up — custom-rank lifecycle and permission-screen control (2026-12-11)

A source-and-test recheck at PR37 head `04bb1ccebf4b52fbae59035e5b00884609640a3c` found that the earlier statement above claiming custom ranks were unsupported had become stale. The current implementation already:
- preserves valid custom rank definitions during startup normalization alongside the seven protected built-in IDs;
- reads rank IDs dynamically for permission editing and assignment;
- creates custom ranks through `POST /api/admin/ranks`;
- prevents deletion of the seven built-in IDs; and
- deletes a custom rank only after an explicit replacement is selected, transactionally migrating live member profiles, subscription plans, active subscriptions and virtual-account rank links while retaining historical audit/history entries. Failed persistence restores the previous collections.

The route regression suite covers custom creation, permission-catalog inclusion, replacement-required deletion, linked-record migration, and rollback on save failure. The older paragraph above describing a seven-rank-only implementation should be read as a historical observation, not the current code state.

The remaining reference-screen mismatch was placement: the red «حذف» action was available in the separate rank-management page, not beside the rank selector in «الصلاحيات». This follow-up adds that owner-only action beside the selector and reveals a replacement-rank chooser only after it is clicked. Built-in ranks never receive the delete action. The existing transactional server route remains the sole deletion path; no direct member-rank reset or destructive fallback was added.

The four quota controls and their server enforcement remain unchanged by this presentation correction. Root `index.html` and `public/index.html` are updated identically.


## PR37 follow-up — room/private conversation isolation and admin content sizing (2026-12-11)

- Root cause found in the browser client: `joinRoom()` changed `currentRoom` and requested the new room without clearing the previous room's `#msgs` transcript. The server already scopes room history and live public messages by room, but stale DOM entries remained visible after navigation, making rooms appear mixed.
- `joinRoom()` now clears the visible transcript and resets scroll position before requesting a different room. `exitRoom()` also clears the transcript. Rejoining the same room does not clear it unnecessarily.
- Added a render-boundary guard in `addMessage()` so a room-scoped message cannot be appended unless its `room` matches the currently selected room (global announcements remain exempt).
- Private text and media event handlers now reject events unless the authenticated client account is actually the sender or recipient, and render only when the active private peer is the other participant. This is defense in depth in addition to the server's pair-filtered history and recipient delivery.
- Admin content sizing now overrides fixed/minimum table widths inside the right pane: tables use the available width and fixed layout with wrapped cells; forms, grids, fields, and images are constrained to the panel; the left vertical navigation remains distinct and the right pane owns its own scroll.
- `index.html` and `public/index.html` are synchronized. Added `tests/client-chat-isolation.test.js` and expanded `tests/admin-navigation.test.js` with regression assertions.
- These changes are in PR #37 only. They have not been merged or deployed. Exact-head GitHub validation is running; no success is claimed until both Node.js verification and the full Validate Rimaz Project workflow finish successfully.

## Corrective follow-up — maintenance reconnect is now implemented (2026-12-11)

The earlier maintenance comparison entries stating that global reconnect was missing or unmapped are superseded by the implementation now present at the current PR head.

- The Maintenance screen exposes an owner-only action labelled «فصل الجميع وإعادة الاتصال».
- It calls `POST /api/admin/reconnect-all`. The server independently requires the authenticated owner; possession of a general admin permission or the member-level `member_reconnect` permission is not sufficient.
- The route enumerates currently connected Socket.IO sockets and emits `admin-force-reconnect` with `scope: 'all'` to each one. It returns the number of sockets for which reconnect was requested, or HTTP 409 when no active sockets exist.
- The existing client handler performs the socket disconnect/reconnect cycle. This is a client-connection refresh only: it does not restart the Node.js process, restart Deplexo, clear chat data, or revoke authentication sessions.
- The route regression test verifies moderator denial, delivery to all active test sockets, and preservation of stored session records.

The label «إعادة تشغيل الدردشة» remains a separate unresolved reference control. The recording does not demonstrate whether that control restarts a process, refreshes clients, or performs another operation. Do not equate it with the now-implemented global reconnect action or expose process control under an ambiguous label.

This correction supersedes earlier statements in this document that «إعادة الاتصال» is absent/unmapped. It does not resolve the separate missing controls for member-status-history deletion, private-media purge, wall-post pinning, or membership pinning. No merge, deployment, production restart, or production data mutation was performed.

## Follow-up — keep only the site's existing ranks and uploaded artwork (2026-12-11)

The owner's clarification is authoritative for this screen: do not copy the reference video's large sample icon collection or create extra ranks to imitate its count.

- The rank list is sourced from the existing `/api/admin/ranks` response and rendered from `window.rankDefinitions`; the screen must not seed additional rank definitions from the video.
- The artwork picker is sourced only from `/api/admin/rank-art` (`db.rankArtCatalog`). A new installation starts with an empty artwork catalog; each image uploaded through the owner-authorized artwork manager is appended to that catalog and becomes an available choice.
- Existing rank IDs, rank assignments, permissions, and rank metadata remain intact. Uploading an artwork adds an artwork choice, not a new rank; assigning artwork changes only the selected rank's visual asset.
- No default crown, shield, star, or other artwork is generated or inserted by this follow-up. The existing four-column grid layout is retained, and future uploads appear through the same catalog-backed rendering path.
- Added a regression test that locks the rank list to the current rank definitions and the artwork choices to the uploaded catalog, including the empty-catalog state and upload route.
