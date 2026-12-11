# Extended frame-by-frame Phone Host admin audit — 2026-12-06

## Scope and evidence

This note records direct observations from the supplied recording `SVID_20261206_143509_1.mp4`, using the available sampled frames around 40–72 seconds and 100–104 seconds, then compares those observations with the current `feature/phonehost-reference-structural-fixes` branch. It is an admin-panel audit only. It does not authorize production changes, merge, deployment, or a restart.

## Exact legacy navigation observed

The vertical menu in the recording appears in this order:

1. السجل
2. الحالات
3. الأعضاء
4. الوهمي الناطق
5. الحظر
6. الصلاحيات
7. فلتر
8. الغرف
9. الإختصارات
10. الإشتراكات
11. الرسائل
12. إدارة الموقع
13. إضافات
14. خروج

The branch's PR #30 description says the admin panel was reorganized to a left vertical menu and that the bot settings remain separate from the «الوهمي الناطق» section. This is a layout and navigation match, not proof of pixel-perfect phone rendering; real-device visual review remains outstanding.

## Legacy virtual-account form

The sampled «الوهمي الناطق» form visibly contains:

- bot/account name
- status
- profile image upload
- room (shown as «الغرفة العامة»)
- a color value (shown as «أخضر»)
- country (shown as «الكويت»)
- one additional blank field whose label is not legible in the sampled frame
- save action
- a table with image, name, rank, country, room, and a further partially clipped column

The frame proves a configurable virtual account record. It does not show an automatic speech schedule, message script, or automatic private-message behavior. Therefore the word «الناطق» alone is not evidence for autonomous speech. PR #30 explicitly scopes virtual accounts to manual speech only and keeps them separate from human members, guests, sessions, and counters. Keep that safety boundary.

### Permission mapping against current enforcement

The following mappings are confirmed by the current permission catalog and route checks; they are semantic matches, not claims that every legacy checkbox has identical UI placement:

| Legacy label | Current capability / route |
|---|---|
| حذف الحائط | `wall_clear` (clear eligible wall posts) and `wall_delete_user` (delete one member's posts) |
| التنبيهات | `member_notifications_manage` toggles a member's notifications |
| تغيير النك / تغيير النكات | `profile_edit` edits display-name decoration and profile colors; `member_status_manage` separately changes member status. Exact legacy distinction between the two labels remains unproven |
| الباند | `ban_room` for room bans; `global_ban` for chat-wide bans |
| الإعلانات | `announcement_post` and `announcement_delete` |
| فتح الخاص | `private_chat_manage` changes a member's private-open setting; `private_chat_override` permits authorized sending despite a closed private chat |
| نقل من الغرف | `room_move` |
| إدارة الغرف / إنشاء الغرفة | `room_create`, `room_edit`, `room_delete`, `room_lock`, `room_image_manage`, `room_pin` |
| إدارة العضويات | Split across member-management capabilities such as `users_view`, `member_account_lock`, `member_password_reset`, and `member_reconnect`; exact legacy bundle not proven |
| إسكات العضو | `mute_room` |
| تعديل لايكات العضو | `grant_likes` and `reset_likes` |
| الفلتر / فلتر المراقبة | `chat_filter_manage` manages blocked, allowed, monitored phrases and monitor log |
| الاشتراكات | `subscriptions_manage` |
| الاختصارات | `shortcuts_manage` |
| رسائل الدردشة | `messages_delete` only confirms message deletion; no evidence that this legacy label means the same thing |
| تعديل الصلاحيات | `permission_manage` |
| الهدايا | `gifts` sends gifts; `gift_catalog_manage` manages gift catalog |
| لوحة التحكم | `panel_access` |
| حذف صورة العضو | `avatar_delete` |

Still unresolved and deliberately not guessed: «كشف النكات», «الغرف الممتلئة والمغلقة», the numeric limit units/reset periods (including 1000 for announcements and fixed rooms), and whether the two legacy nick labels represent separate actions. The current public room-creation endpoint is also distinct from the admin-only room-management endpoint; do not conflate them without establishing the intended legacy behavior.

## Legacy rank-permission controls

The sampled permission editor shows independent enable checkboxes and numeric fields for at least:

- حذف الحائط
- التنبيهات
- تغيير النك
- تغيير النكات
- الباند
- الإعلانات (numeric value shown: 1000)
- فتح الخاص
- نقل من الغرف
- إدارة الغرف
- إنشاء الغرفة
- أقصى حد للغرف الثابتة (numeric value shown: 1000)
- إدارة العضويات
- إسكات العضو
- تعديل لايكات العضو
- الفلتر
- الاشتراكات
- الاختصارات
- رسائل الدردشة
- فلتر المراقبة
- تعديل الصلاحيات
- الهدايا (numeric value shown: 1000)
- كشف النكات
- لوحة التحكم
- الغرف الممتلئة والمغلقة
- حذف صورة العضو

These are reference labels and sample values, not a verified description of every value's enforcement. In particular, the numeric limits may be per-day, per-action, per-rank, or lifetime; the recording does not establish the unit or reset window. Do not copy the numbers as production defaults without evidence.

## Legacy site-settings fields observed

A sampled «إدارة الموقع» screen shows:

- site description
- keywords
- a «JavaScript السكربت» field marked «للمبرمجين فقط»
- template, content, and button colors
- daily-message interval (shown as 5 minutes)
- likes required to send room messages (shown as 8)
- likes required for wall posts (shown as 10)
- likes required to upload audio/video to the wall (shown as 500)
- interval between wall messages (shown as 0 minutes)
- allow visitor entry (checked)
- allow registration (checked)
- a further likes threshold field continues below the sampled viewport; its full label/value need a clearer frame

### Current Rimaz comparison

Confirmed in the current branch's `lib/admin/site-settings-routes.js`:

- `allowGuests` and `allowRegistration` are persisted and enforced by the guest-entry and registration routes.
- global theme/content/button colors are normalized to safe hex values.
- metadata title, description, and keywords are bounded and returned publicly.
- the app has one site-level `defaultAvatarUrl` asset field, in addition to logo and login banner.
- generic like thresholds are stored as named `likeThresholds` and enforced by their respective application paths.
- the daily-message interval is now editable in the site-settings UI, persisted by `lib/admin/site-settings-routes.js`, bounded to integer minutes from 1 to 1440, and covered by regression tests. The welcome-message scheduler consumes the same saved interval.

Implemented from the exact visible labels and values in the recording:

- room-message likes threshold: `likeThresholds.roomMessage`, default 8; enforced by both HTTP and Socket.IO message paths
- wall-post likes threshold: `likeThresholds.wallPost`, default 10; enforced before a text wall post is persisted
- wall media likes threshold: `likeThresholds.wallMedia`, default 500; enforced before wall media is accepted, and rejected staged uploads are removed
- all three thresholds are editable in site settings, validated as non-negative integers up to 1,000,000, and covered by regression tests
- full-permission administrators are exempt, consistent with the existing likes-gate policy

Still unresolved from the recording:

- wall-message interval (shown as 0 minutes); the recording does not establish whether this is a per-member cooldown, a global publishing interval, or another rule
- the exact lower-page likes threshold whose label/value are outside the sampled viewport
- the second image upload slot visible below «رفع صورة مستخدم» in the reference frame

Do not implement these unresolved fields until their exact target and enforcement semantics are established.

The arbitrary JavaScript field is intentionally not reproduced in Rimaz: executing administrator-supplied JavaScript would create a stored-XSS and account-takeover path. The label «للمبرمجين فقط» does not make that execution safe.

## Legacy profile/settings panel

The profile panel sampled near 100–104 seconds visibly offers name/status and color editing, font size, image change/delete, private-chat disable, notification disable, announcement, room management, password change, control panel, and logout. These are member-facing profile controls in the reference chat, not all admin-panel features. Preserve the user's scope restriction: do not modify public/private chat UI while doing the admin comparison.

## Implementation disposition

- Already represented in PR #30 scope: left vertical admin navigation, separate bot-management tab, separate manual virtual-account workflow, filter lists, wall maintenance actions, and permission-race hardening.
- Existing app capabilities must be reused rather than duplicated: guest/registration switches, room management, shortcuts/smileys, subscriptions, announcements, bot settings, wall moderation, and the site identity assets.
- Needs exact semantic mapping before implementation: the second default-image slot, the extra virtual-account field, numeric permission units/reset periods, the lower site likes threshold, and wall-message interval.
- Security-sensitive exclusion: arbitrary JavaScript execution.
- Deferred pending verified behavior: «كشف النكات», «تثبيت الحائط», «تثبيت العضويات», and restart-chat controls.

## Safety / release status

The current implementation changes are on PR #30. GitHub validation for commit `d217a7a7e58c4677417104c5fc9c48b3b91b1380` completed successfully: 548 tests passed, 0 failed; JavaScript syntax, dependency audit, production container build, and HTTP/Socket.IO smoke test all passed. PR #30 remains open and unmerged. No production data, hosting settings, persistent volume, or live deployment was changed; physical-phone visual verification and explicit release approval remain required.


## Follow-up audit — numeric rank limits and room controls

A second source inspection checked the current route behavior rather than inferring the legacy numeric field meanings:

| Area | Verified current behavior | What remains unknown |
|---|---|---|
| Room creation | Both `POST /api/rooms` and `POST /api/admin/room` reject creation when the shared `db.rooms.length` reaches 250. This is a site-wide room-count ceiling, not a per-rank allowance. | The reference's «أقصى حد للغرف الثابتة = 1000» may be a per-rank quota for pinned/fixed rooms; the recording does not prove whether it means a total, per-rank, or another unit. |
| Room pinning | Admin pin/unpin is a separate boolean operation protected by `room_pin`. The inspected handler does not enforce a numeric pinned-room quota. | Whether «الغرف الثابتة» means pinned rooms, persistent rooms, or a separate legacy room type is not established. |
| Room capacity | A room's member capacity is independently bounded to 2–200. This is the number of occupants per room, not the number of rooms a rank can create. | No evidence links this field to the legacy 1000 value. |
| Announcements | The admin broadcast route checks `announcement_post`; announcement text is truncated to 2,000 characters. There is no inspected per-rank quota of 1,000 announcements. | The legacy numeric 1000 could mean a quota, character count, or another limit; the video does not show units or reset period. |
| Gift sending | The admin gift route checks `gifts` and replaces the member's current gift record with one selected catalog gift. | The legacy numeric 1000 is not represented as a verified send quota in this route. |
| Gift catalogue | The upload route caps each catalogue at 200 entries, separately for standard and VIP catalogues, and requires animated GIF files. | The legacy numeric 1000 is not evidence that the catalogue should allow 1,000 items; it may be a different permission limit. |

### Decision

Do not silently change the global room ceiling from 250 to 1,000, because the legacy field is explicitly «أقصى حد للغرف الثابتة» and may not refer to all rooms. Do not reinterpret the announcement or gift values as character limits or quotas. The present branch has no confirmed numeric rank-quota model for these three labels. Implementing a quota now would invent behavior and could expand resource usage or delegated privileges.

A safe next implementation requires either a clearer recording/frame of the numeric controls and their adjacent labels/help text, or a documented product rule defining the unit and reset window. Until then, retain current enforcement and mark these controls as semantic gaps, not completed matches.


## External terminology check — «كشف النكات»

A web search found the phrase used as a member-card action in other Arabic chat interfaces, grouped alongside banner and gift actions (for example, the live page at https://sahr0.com/teams-chat labels a section «البنرات و كشف النك» and places «كشف النكات» beside banner/gift actions). A separate Arabic chat-development brief describes a rank restriction: a monitor must not use «كشف النكات» against a monitor above them in rank (https://mostaql.com/project/650049-%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D9%85%D9%88%D9%82%D8%B9-%D8%B4%D8%A7%D8%AA-%D9%83%D8%AA%D8%A7%D8%A8%D9%8A-%D9%84%D9%84%D8%AC%D9%88%D8%A7%D9%84).

This supports treating it as a separate, rank-protected member-card action. It does **not** establish exactly which nickname data is revealed, whether it is current/previous display names, or the storage and retention rules. The current repository search did not locate a confirmed nickname-history data model or route. Therefore no feature has been implemented under this label; do not substitute IP/device fingerprinting, cross-account identity matching, or private account information. Exact display behavior and allowed data still need a direct reference interaction or a precise product rule.


## Follow-up audit — room-management capabilities and member movement

The current source and focused route tests confirm these independent admin actions:

| Action | Enforced capability | Verified behavior |
|---|---|---|
| Create room | `room_create` | Admin creation checks the shared site-wide room count (250) and unique name. A newly pinned room additionally requires `room_pin`. |
| Edit room details | `room_edit` | Updates name, description, welcome message, theme, required likes, capacity, and voice-room microphone count; invalid values are rejected and failed saves roll back. |
| Delete room | `room_delete` | Protects the built-in `public` and `voice` rooms; clears room bans/mutes and runtime membership only after a successful save. |
| Lock/unlock room | `room_lock` | Stores a bcrypt password hash; password length is validated and failed saves restore the prior state. |
| Pin/unpin room | `room_pin` | Separate boolean action; create-as-pinned also checks this capability. There is no numeric pin quota in the inspected route. |
| Room image | `room_image_manage` | Upload and delete are permission-gated; authorization is rechecked after multipart parsing and inside the persistence transaction. |
| Move a member | `room_move` | Requires the member to be online; protects the owner and higher-ranked targets, verifies the destination exists, and emits a targeted move to the member's active sockets. |
| Room entry | Not an admin-only operation | The membership handler separately checks password, room capacity, and any per-room likes threshold. Capacity is occupants per room, bounded in admin create/edit to 2–200. |

The focused room-administration tests cover exact capability denial, rollback on failed saves, owner-protected built-in rooms, room pin permission, and upload permission revocation during parsing/transaction. The member-move route has a separate central permission check and owner/higher-rank protection.

### «الغرف الممتلئة والمغلقة» remains unresolved

The current admin data projection includes each room's safe fields, a derived `locked` boolean (from the stored password hash), and current `online` occupancy. The room record also carries its `capacity`, so a client can derive whether the room is full. Room data is included for administrators with at least one relevant room-management/moderation capability; there is no standalone `full_or_locked_rooms_view` capability in the current permission catalog or a dedicated endpoint with that name.

This is not enough to conclude that the legacy checkbox meant «عرض الغرف الممتلئة والمغلقة». It could instead enable a special filter/list, a management action, or both. No implementation is added until the reference interaction identifies what becomes visible or enabled when this checkbox is toggled. In particular, do not treat it as an alias for `room_lock`, which changes a room's password, or for `room_view`, which is not a current independent capability.

### Scope decision

The public `POST /api/rooms` endpoint is intentionally a member-facing room-creation flow, distinct from `POST /api/admin/room`; it is outside this admin-only audit and has not been changed. Current room administration is granular and has regression coverage; no extra generic «إدارة الغرف» super-permission or guessed «الغرف الممتلئة والمغلقة» permission should be introduced.


## Follow-up audit — member administration and nickname-related labels

The current member-profile route implementation narrows the earlier permission mapping:

- `profile_edit` does **not** rename the registered account/login name. It changes the member's display-name decoration (`displayName`) and three profile colors (`nameColor`, `fontColor`, `bgColor`). It protects the owner and higher-ranked targets and restores the profile if persistence fails.
- `member_status_manage` is a separate action for setting a member status; it records update time and the acting administrator and rolls back on save failure.
- `member_account_lock` applies only to registered member accounts. Locking persists `adminLocked`, revokes active sessions transactionally, and disconnects them only after the save succeeds. The owner is protected.
- `member_password_reset` applies only to registered accounts, validates the new password at 8–72 UTF-8 bytes, hashes it with bcrypt, revokes existing sessions, and rolls back the password/session state if persistence fails. The owner is protected.
- `member_reconnect` works for an online member or guest, requests a client reconnect without revoking its session, and rejects offline targets. The owner is protected.
- `member-stats` is separate: changing likes requires `grant_likes`; changing points currently requires `panel_access`.

This means the earlier legacy labels «تغيير النك» and «تغيير النكات» cannot safely be mapped to account-name changes based on current implementation. The existing `profile_edit` action edits decoration/colors, not the underlying registered name; `member_status_manage` changes status. The reference labels' exact intended effects remain unproven, and no account-name rename feature has been added.

Likewise, the legacy «إدارة العضويات» checkbox appears broader than any one current capability. Current behavior is deliberately split into view, lock/unlock, password reset, reconnect, and other member actions with independent checks. Do not collapse these into one broad permission without proof of the legacy checkbox's actual scope.


## Follow-up — implemented rank quotas and reference settings (2026-12-09)

The earlier numeric-limit decision above is superseded on PR #37. The rank editor now exposes and persists all four reference numeric controls. `kickDaily` applies to chat-wide expulsion (`global-kick`), `announcementsDaily` applies to each admin broadcast publication, `giftsDaily` applies to both gift endpoints, and `fixedRooms` caps concurrently pinned rooms attributed to the acting account. Daily counters use the Asia/Baghdad calendar day and are persisted atomically with each action; failed writes restore the previous counter and action state. Legacy ranks without explicit quotas are initialized to the sample value 1000; valid existing configured values are retained. This is a documented interpretation cross-checked against public Arabic chat subscription pages, not a claim to have inspected the private backend of `sahr.gq`.

The site-settings fallback thresholds now match the reference frames (100, 2000, 10, 5000, 7000, 90000, 8, 10, 500 in the displayed feature order); explicitly configured database values are preserved. The programmer-only arbitrary JavaScript field remains intentionally unsupported for stored-XSS safety. «كشف النكات» and device/country identity restrictions remain unimplemented until the exact data revealed and reliable identifiers are established.


## Follow-up — restricted room access and «كشف النكات» (2026-12-09)

The «الغرف الممتلئة والمغلقة» permission is now implemented as `room_access_restricted`, which bypasses room password and capacity checks only. It does not bypass bans, voice-module shutdown, or room like thresholds. Permission schema is version 17.

External chat membership descriptions clarify «كشف النكات» as revealing how many memberships/accounts are associated with a member and device (https://www.shfaq.net/subscriptions). Rimaz has no stable device identifier or device/account linkage model; do not add hidden browser fingerprinting or IP correlation. This remains pending an explicit privacy and product decision.
