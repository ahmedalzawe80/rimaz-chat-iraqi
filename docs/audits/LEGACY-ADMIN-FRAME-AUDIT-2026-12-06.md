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
- a daily-message interval field is preserved in the settings object, but this route constructs its next settings object using the stored interval rather than accepting a new interval from the request body. The separate welcome-message workflow must be checked before claiming the video control is fully matched.

Not yet proven to match the legacy semantics:

- room-message likes threshold
- wall-post likes threshold
- wall audio/video upload threshold
- wall-message interval
- the exact lower-page likes threshold
- the second image upload slot visible below «رفع صورة مستخدم» in the reference frame

Do not map the reference values 8, 10, 500, or 0 onto the existing generic thresholds by guesswork. The exact action and scope must match first.

The arbitrary JavaScript field is intentionally not reproduced in Rimaz: executing administrator-supplied JavaScript would create a stored-XSS and account-takeover path. The label «للمبرمجين فقط» does not make that execution safe.

## Legacy profile/settings panel

The profile panel sampled near 100–104 seconds visibly offers name/status and color editing, font size, image change/delete, private-chat disable, notification disable, announcement, room management, password change, control panel, and logout. These are member-facing profile controls in the reference chat, not all admin-panel features. Preserve the user's scope restriction: do not modify public/private chat UI while doing the admin comparison.

## Implementation disposition

- Already represented in PR #30 scope: left vertical admin navigation, separate bot-management tab, separate manual virtual-account workflow, filter lists, wall maintenance actions, and permission-race hardening.
- Existing app capabilities must be reused rather than duplicated: guest/registration switches, room management, shortcuts/smileys, subscriptions, announcements, bot settings, wall moderation, and the site identity assets.
- Needs exact semantic mapping before implementation: the second default-image slot, the extra virtual-account field, numeric permission units/reset periods, the lower site likes threshold, room-message/wall likes thresholds, wall media threshold, and wall-message interval.
- Security-sensitive exclusion: arbitrary JavaScript execution.
- Deferred pending verified behavior: «كشف النكات», «تثبيت الحائط», «تثبيت العضويات», and restart-chat controls.

## Safety / release status

This is a documentation-only audit update. No application code, production data, hosting settings, persistent volume, or live deployment is changed. PR #30 remains open and unmerged; visual verification on a physical phone and explicit release approval remain required.
