# مشروع المطابقة الجذرية للوحة إدارة ريماز – مرجع 6 كانون الأول 2026

**اسم الاسترجاع:** خطة المطابقة الجذرية للوحة الإدارة  
**المستودع:** `ahmedalzawe80/rimaz-chat-iraqi`  
**الفيديو المرجعي:** `SVID_20261206_143509_1.mp4` (117.75 ثانية تقريباً)  
**تاريخ الخطة:** 2026-12-07

## 1) اتفاق العمل الملزم
- ممنوع الترقيع: لا CSS overrides متراكمة، ولا حلول مؤقتة لإخفاء الخلل.
- إصلاح السبب من الجذر عبر الواجهة والـ handlers والـ API والتحقق والصلاحيات والتخزين والأحداث اللحظية حسب الحاجة.
- لا نخترع وظيفة أو معنى لحقل لم يثبته الفيديو أو الكود أو مصدر موثوق؛ نضعه ضمن «غير محسوم».
- لا نكرر endpoint أو نموذج بيانات لوظيفة موجودة وصحيحة.
- نحافظ على الدردشة العامة والخاصة خارج نطاق لوحة الإدارة.
- لا حذف/استعادة/إعادة تشغيل/نشر إنتاجي قبل شروط السلامة والنسخ الاحتياطي وبيئة الاختبار والموافقة المناسبة.

## 2) ترتيب قائمة المرجع
السجل، الحالات، الأعضاء، الوهمي الناطق، الحظر، الصلاحيات، فلتر، الغرف، الاختصارات، الاشتراكات، الرسائل، إدارة الموقع، إضافات، خروج.
«إدارة البوتات» الآمرة في ريماز مستقلة عن «الوهمي الناطق» ولا تدمج معه.

## 3) ما ثبت من المرجع

### السجل
حسب توضيح المستخدم: جدول الحالة، العضو، الزخرفة، IP. تدقيق البحث والتنقل ومصدر كل سجل.

### الحالات
حسب توضيح المستخدم: جدول الحالة، العضو، العضو الثاني، الغرفة، IP. تدقيق أنواع الأحداث والحقول الاختيارية.

### الأعضاء
حسب توضيح المستخدم: جدول العضو، الزخرفة، IP. يجب فتح القسم ومراجعة بقية الوظائف الموجودة قبل اعتمادها.

### الوهمي الناطق
الفيديو يظهر نموذج حساب افتراضي: الاسم، الحالة، صورة الملف، الغرفة، اللون/الرتبة، الدولة، حقل إضافي غير واضح، وحفظ. ويظهر جدولاً بالصورة والاسم والرتبة والدولة والغرفة وعمود آخر غير واضح. لا نستنتج وجود كلام آلي مجدول من الاسم وحده. يبقى منفصلاً عن الأعضاء والزوار والجلسات والحسابات الآمرة.

### الصلاحيات
محرر لكل رتبة/مجموعة: اختيار المجموعة، الاسم، الأيقونة/الزخرفة، مفاتيح تمكين وحدود رقمية. التسميات المقروءة تشمل: حذف الحائط، التنبيهات، تغيير النك، تغيير النكات، الباند، الإعلانات، فتح الخاص، النقل من الغرف، إدارة الغرف، إنشاء الغرفة، أقصى حد للغرف الثابتة، إدارة العضويات، إسكات العضو، تعديل لايكات العضو، الفلتر، الاشتراكات، الاختصارات، رسائل الدردشة، فلتر المراقبة، تعديل الصلاحيات، الهدايا، كشف النكات، لوحة التحكم، الغرف الممتلئة والمغلقة، حذف صورة العضو.
الأرقام الظاهرة لا تثبت وحدات القياس أو فترة إعادة الضبط؛ لا تنقلها كحصص إنتاجية قبل إثبات معناها. لا تدمج صلاحيتين متشابهتي الاسم دون دليل.

### إدارة الموقع
الفيديو يثبت إعدادات اسم/عنوان ووصف الموقع والكلمات الدلالية وحقل JavaScript للمبرمجين وألوان القوالب والمحتوى والأزرار وحدود/مدد الرسائل والإعجابات وإعدادات الحائط والسماح للزوار والتسجيل.
ويظهر رفع شعار الموقع، بنر الدخول، صورة المستخدم الافتراضية، وصورة الغرفة الافتراضية.
تنفيذ JavaScript إداري اعتباطي خطر أمني؛ لا نفعّله لمجرد وجوده بالمرجع، ونبحث عن بديل آمن أو نبقيه معطلاً.

### الإضافات والأصول
الفيديو يظهر شبكة زخارف/تيجان وأيقونات مع حذف لكل عنصر، وقسم ابتسامات برمز وحقل رقم وحذف لكل عنصر وزر إضافة. تدقيق بقية شبكات الأيقونات والهدايا وربطها بمخازن الأصول الحالية.

### الغرف والاشتراكات
الغرف: تدقيق الخصائص والقفل والحذف والصورة والتثبيت ونقل الأعضاء، وعدم افتراض أن «الغرف الثابتة» هي الحد العام للغرف.
الاشتراكات: تدقيق العضو والزخرفة والمدة والأيام المتبقية والإجراءات الفعلية.

### إضافات/الصيانة
تدقيق سجلات الإدارة والفلتر والحائط وإعادة الاتصال والبنرات والنسخ الاحتياطي والاستعادة والراديو وقواعد البيانات. العمليات الحساسة أو الغامضة (إعادة تشغيل الدردشة، حذف ملفات الخاص على نطاق شامل، تثبيت الحائط/الأعضاء، عدد التكرار) لا تنفذ بالتخمين.

## 4) ملفات ومسارات التدقيق
- `index.html`, `public/index.html`: واجهة الإدارة وربط أحداث الأزرار.
- `lib/admin/audit-log-policy.js`, `login-history-routes.js`, `member-action-routes.js`, `member-decoration-routes.js`, `member-profile-routes.js`, `rank-permission-routes.js`, `room-administration-routes.js`, `room-moderation-routes.js`, `chat-filter-routes.js`, `subscription-routes.js`, `site-settings-routes.js`, `control-center-routes.js`, `backup-snapshot-routes.js`, `full-backup-restore-routes.js`, `gift-routes.js`، وباقي مسارات الأصول والاختصارات.
- الاختبارات المقابلة في `tests/` لكل route/policy.
- نبني على الوثائق الموجودة: `docs/audits/LEGACY-ADMIN-FRAME-AUDIT-2026-12-06.md`, `LEGACY-CONTROL-BUTTON-RESEARCH-2026-12-06.md`, `LEGACY-ADMIN-COMPARISON-2026-12-05.md`, `docs/project/CHECKPOINT-2026-12-06-PHONEHOST-REFERENCE.md`, `VIRTUAL-ACCOUNTS-DESIGN-2026-12-06.md`.

## 5) بطاقة التدقيق الإلزامية لكل زر
1. سلوك المرجع وتوقيته/لقطته.
2. الحقول والجداول وأفعال المستخدم.
3. handler في الواجهة ومصدر البيانات.
4. endpoint والتحقق/schema.
5. authorization والرتبة والمالك والحماية من تجاوز الصلاحيات.
6. التخزين والمعاملات وrollback وآثار ما بعد الحفظ.
7. Socket.IO/التحديث الفوري عند الحاجة.
8. الاختبارات والفجوات.
9. الحالة: صحيح / غير مطابق / معطّل / مفقود / غامض / غير آمن.
10. قرار الإصلاح البنيوي والاختبارات المطلوبة.

## 6) مراحل التنفيذ
A. جرد كل أزرار الإدارة وربطها بالـ handlers والـ APIs والاختبارات.  
B. تدقيق السجل والحالات والأعضاء والحظر.  
C. تدقيق الصلاحيات والرتب من الواجهة إلى enforcement بالخادم.  
D. تدقيق الوهمي الناطق والفلتر والغرف والاشتراكات والرسائل.  
E. تدقيق إدارة الموقع وأصول الشعار والبنر والصور والألوان والزخارف والابتسامات والهدايا.  
F. تدقيق الإضافات والصيانة والنسخ الاحتياطي والاستعادة ومخاطرها.  
G. إصلاحات جذرية على دفعات صغيرة مترابطة مع اختبارات regression/integration.  
H. تشغيل الاختبارات على آخر commit ومراجعة diff ومعاينة staging/الجهاز قبل الإصدار.

## 7) معايير القبول
- البيانات تأتي من المصدر الصحيح.
- كل زر ينفذ وظيفته المعلنة، أو يوضح أنه غير متاح.
- التحقق من المدخلات ومعالجة فشل الحفظ دون فقدان البيانات.
- الخادم هو المرجع النهائي للصلاحيات.
- لا يمكن تزوير الهوية أو الصلاحيات من العميل.
- اختبارات نجاح ورفض وحدود وفشل تخزين وتزامن.
- لا تكرار للوظائف.
- العرض يعمل على الهاتف والكمبيوتر دون قصّ التفاصيل.

## 8) نقطة الاستئناف
- فرع العمل: `feature/admin-reference-root-audit` مبني على `main`.
- PR #31 لتعديلات عرض الشريط والجداول منفصل عن إعادة بناء وظائف الإدارة؛ لا نخلطهما.
- أول عمل برمجي: جرد دوال الإدارة في `index.html` ومقارنتها بمسارات `lib/admin` واختباراتها، ثم تحديد أول فجوة مؤكدة.
- هذه الخطة لا تمنح موافقة على عمليات إنتاجية أو نشر.

## User clarification after the first video pass
The user explicitly emphasizes that the «إدارة الموقع» workflow in the reference includes smileys, rank/decorative artwork, and the site logo—not just generic site settings. Treat these as part of the reference workflow to map together, while preserving distinct backend permissions and storage ownership. Do not assume that current separate tabs («إضافات», «الرتب», «الهدايا», «بنرات الدردشة») reflect the reference's grouping. The exact sequence and subgroups must be checked against the video's scroll positions and the user's wording.


## Progress checkpoint — 2026-12-07

- [x] Save the named master plan and initial source audit.
- [x] Implement the «السجل» login table with status/member/decoration/anonymized-IP columns, successful-login decoration snapshots, and durable failed-password events.
- [x] Implement the «الحالات» activity table from the existing admin audit stream with actor/affected member/room/anonymized-IP fields and server-enforced detail permissions.
- [x] Keep root and public entry files byte-identical.
- [x] Implement the «الأعضاء» reference table with permission-safe IP projection.
- [ ] Continue source-to-video mapping for ban, rank permissions, rooms, shortcuts, subscriptions, messages, site management, and maintenance.
- [ ] Run final CI, review the complete diff, and inspect on staging before merge/deployment.

Current code work remains on `feature/admin-reference-root-audit` in PR #32. No production deployment has been performed.


## Progress checkpoint — member directory

- [x] Render «الأعضاء» as a table: member, decoration, IP, actions.
- [x] Gate live IP by `member_ip` and higher-rank/owner protections.
- [x] Permit only anonymized last-login IP under `audit_details_view`.
- [x] Keep the member status editor in the member section.
- [x] Integrate the full-viewport admin overlay correction into this branch rather than leaving the earlier width PR as a separate dependency.

The remaining buttons still require section-by-section source mapping and implementation; they have not been declared complete.


## Next implementation order after the three tables

1. Rebuild «الحظر» only after defining the real VPN provider boundary, browser/OS policy, and a non-fingerprinting device token. Do not add cosmetic toggles.
2. Align «الصلاحيات» with the reference's visual rank grid while keeping the seven existing rank IDs, server-side permission validation, and account overrides.
3. Consolidate site identity, site settings, rank art, gift icons and smileys under one «إدارة الموقع» workspace, preserving existing endpoints and fine-grained permissions.
4. Continue the remaining buttons (filter, rooms, shortcuts, subscriptions, messages, additions) with the same route/data/persistence audit before editing.


## Progress checkpoint — permissions and site grouping

- [x] Add visual rank-shape selector to «الصلاحيات» and preserve the seven stable rank IDs.
- [x] Return only safe rank display metadata from the permission API.
- [x] Group site identity/logo, site settings, rank artwork and smileys/gifts under «إدارة الموقع» internal navigation.
- [x] Preserve separate server permission enforcement for every grouped section.
- [ ] Rebuild the «الحظر» controls after the VPN/device/browser policy design is verified.
- [ ] Continue audit and implementation of filter, rooms, shortcuts, subscriptions, messages and additions.


## Progress checkpoint — subscription and messages

- [x] Convert subscription history from cards to a table with member decoration, latest duration, and remaining days.
- [x] Convert the admin message list to a searchable table with delete action.
- [x] Keep «إضافات» as a distinct top-level section; keep smileys, gifts, rank artwork and site identity under «إدارة الموقع».
- [ ] Finish the remaining «الحظر» policy and the remaining buttons after route/data audit.


## Progress checkpoint — rooms

- [x] Convert the current rooms list to a searchable table while preserving room creation and every existing room action.
- [x] Keep each room action gated by its dedicated permission.
- [ ] Finish the ban policy, shortcuts table, filter review, and the remaining Add-ons controls.


## Progress checkpoint — shortcut catalog validation

- [x] Enforce unique shortcut titles on the server (trimmed, whitespace-normalized, case-insensitive), not only in the browser UI.
- [x] Enforce unique smiley shortcuts on the server and normalize Arabic/Persian digit variants before comparison.
- [x] Reject duplicate catalog identifiers before mutating either list.
- [x] Add focused route regression tests for all three rejection paths and verify the previous in-memory catalog remains unchanged.
- [ ] Run the complete CI suite against the latest branch head; connector status has not yet reported a run for the newest commits.

No production deployment, merge, restart, or live-data mutation was performed.


## Progress checkpoint — strict filter input validation

- [x] Reject malformed non-array filter fields and non-text list entries at the server boundary.
- [x] Reject phrases longer than 60 characters rather than silently truncating and changing the user's configured phrase.
- [x] Preserve the previous filter configuration and skip persistence on invalid input; add regression tests for malformed arrays, non-text entries, and overlong phrases.
- [x] Align the admin editor with server validation so it reports overlong phrases without truncating them.
- [x] Keep `index.html` and `public/index.html` byte-identical after the editor change.
- [ ] Wait for exact-head CI results and continue the remaining reference mapping.


## Progress checkpoint — Add-ons control mapping and regression correction (2026-12-07)

- [x] Fix «عرض سجل الحالات» in the Add-ons maintenance card so it opens the «الحالات» page, not the login-attempt «السجل».
- [x] Add a regression assertion for the correct `adminTab('statuses')` navigation target.
- [x] Verify `index.html` and `public/index.html` are byte-identical after the fix.
- [x] Confirm exact-head Node.js verification and full validation passed, including regression tests, production container build, and HTTP/Socket.IO smoke test. The full run is [#47807672162](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/47807672162); Node.js verification is [#47807672388](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/47807672388).
- [x] Expand the button matrix for the reference «إضافات» screen and document evidence boundaries for every currently unresolved control.
- [x] Audit private-media lifecycle across `server.js`, `lib/chat/private-media-routes.js`, `lib/chat/private-conversation-routes.js`, and `lib/chat/media-upload-routes.js`.
- [x] Confirm private messages are transient, startup purges old private history/media, runtime cleanup is reference-aware, playback revalidates account ownership, and no all-files admin endpoint exists.
- [ ] Do not implement «حذف ملفات الخاص» as a blanket directory purge. Wait for evidence whether the reference means orphan cleanup, selected-conversation deletion, or a full purge after stopping the service; any future destructive implementation requires owner-only authorization, preview/count, explicit confirmation, audit record, and isolated-data tests.
- [ ] Continue with «إعادة الاتصال», «إضافة بنر», «عدد مرات التكرار», and «قواعد البيانات» by mapping exact state, APIs, authorization, and persistence before adding controls.
- [ ] Continue the separate audit of «الحظر» after verifying VPN/browser/device policy and privacy boundaries.

Latest branch head after this checkpoint: `a22816be788057db50180279c041d6a15f6bf123`. PR #32 remains open and unmerged; no production deployment, restart, or live-data mutation was performed.


## Progress checkpoint — final Add-ons semantics audit (2026-12-07)

- [x] Verify wall/member pin controls against wall routes and online-presence projection: only room pinning is implemented; wall posts and online members have no matching pin state/action.
- [x] Verify repeat policy: three identical messages per session in a five-second window, with independent public/private counters; reference meaning and scope remain unproven.
- [x] Verify the three distinct banner systems: login-page banner toggle, per-rank chat banners, and personal member banners. No single switch has been proven equivalent to «إضافة بنر» in the video.
- [x] Verify reconnect behavior: the existing endpoint sends a targeted reconnect event to a named member's active sockets; it is not a global enable/disable setting.
- [ ] Obtain exact reference semantics before implementing any of these ambiguous controls.
- [ ] Continue with the reference database table and ban-policy screens only after source/data and privacy boundaries are verified.

Latest documentation checkpoint commit: `836bf1e7f1d0de31080813de9f53ff1f5b3e97fe`. The latest application-code/test head remains `3e38ed05c835aaa506c39dd4eed652188844a7ae`, whose CI checks passed. PR #32 is open/unmerged and no live production action has been performed.


## Progress checkpoint — global ban/unban control repair (2026-12-07)

- [x] Trace the reference-aligned moderation UI: room ban (15 minutes), global member ban (5 minutes), and active global name/IP ban list are distinct controls.
- [x] Find a broken UI/API contract: `adminGlobalUnban()` called `POST /api/admin/global-unban`, but no matching route existed in the repository. The displayed unban buttons therefore failed.
- [x] Add `POST /api/admin/global-unban` behind `requireAdmin` and the exact `global_ban` permission.
- [x] Validate IP input using the same `normalizeIp` helper used by trusted client-IP resolution.
- [x] Remove only the selected row: an IP-row action removes only that IP ban; a name-row action removes only that name ban. This prevents the UI from clearing both restrictions when the user selects one row.
- [x] Persist changes transactionally and restore the original map if saving fails.
- [x] Add regression tests for route registration, IP/name separation, permission denial, invalid target/IP, and rollback on persistence failure.
- [x] Verify root/public HTML remains byte-identical; this change does not alter chat UI.
- [ ] Wait for full production-container HTTP/Socket.IO smoke test on head `28ad0be26dd74025239908f7df92baa0824e2b36`; syntax and regression test steps have passed, production container build has passed, smoke test was still running at checkpoint.
- [ ] Continue review of the reference ban screen for exact permanent/temporary durations, IP/alias semantics and safe privacy retention; do not expand data collection or add device fingerprints without evidence and privacy review.

PR #32 remains open/unmerged. No production deployment, restart, live ban changes, or other live data mutation was performed.


## Ban-screen follow-up — permission boundaries and validation

- [x] Hide room-ban list «رفع الحظر» unless the viewer has `ban_room`; the server already filtered the list for either `ban_room` or `kick_room`, so a kick-only moderator previously saw a non-functional unban button.
- [x] Hide global-ban list «رفع الحظر» unless the viewer has `global_ban`; the list can also be returned to a global-kick-only moderator.
- [x] Clarify confirmations: lifting an IP restriction removes only that IP entry and may leave the name ban active; lifting the name entry may leave IP restrictions active.
- [x] Apply higher-rank target protection to global unban when a linked name is supplied. Orphan IP entries without a linked name can be cleared only by the owner.
- [x] Add regression assertions for permission visibility and route tests for higher-rank protection / owner-only orphan-IP cleanup.
- [x] Recheck root/public HTML byte identity.
- [ ] Verify the latest full CI run before closing this checkpoint.


## Research checkpoint — «كشف النكات» vs live IP display

- [x] Compare the current member-card action with public descriptions from similar Arabic chat services.
- Current implementation: `showMemberIp(name)` calls `GET /api/admin/member-ip/:name`; the endpoint returns current active connection IP and room only, and is gated by `member_ip`, owner protection, and higher-rank protection.
- Public feature descriptions in comparable chat subscriptions describe «كشف النكات» as discovering/counting multiple memberships associated with a member/device, not merely displaying one live IP. These are comparable-site descriptions, not proof of the exact unavailable reference implementation.
- [ ] Do not present the current live-IP display as a completed «كشف النكات» feature.
- [ ] Keep true alias/device correlation unresolved until the exact reference behavior and privacy policy are established. Do not add browser/device fingerprinting, covert tracking, or automatic identity links based only on shared IP; shared networks can represent unrelated people.
- The reference «مسح سجل كشف الأسماء» also remains unresolved because this repository has no dedicated alias-detection event log.

## Ban-screen follow-up — expiry and list consistency audit (2026-12-07)

- [x] Verify global-ban expiry enforcement: `globalBanStatus()` removes expired name/IP entries lazily when a matching login or socket is checked, schedules persistence, and returns remaining-time details for active bans.
- [x] Verify global-ban list projection: `/api/admin/data` includes only global name/IP entries whose `until` is in the future.
- [x] Verify room-ban enforcement: `roomBanned()` rejects expired timed entries on room access and schedules deferred persistence cleanup; legacy string entries remain permanent.
- [x] **Found and fixed UI consistency issue:** the `/api/admin/data` room-ban projection previously serialized expired timed records, so stale 15-minute bans could remain visible until the member next attempted room entry.
- [x] Extract `projectActiveRoomBans()` into `lib/admin/room-ban-projection.js`; the admin list now hides expired timed records, retains active timed bans and legacy permanent entries, and does not mutate stored state when the panel opens.
- [x] Add focused tests for expiry boundary, active/permanent entries, malformed rows, and source immutability. Exact-head CI is pending; do not claim test execution until workflow results are verified.
- [x] Confirm the room-ban UI has separate controls for room-specific ban/unban, kick, and mute; global ban/unban is a separate flow. The current global list correctly distinguishes name and IP rows and warns that removing one does not remove the other.
- [ ] Do not add VPN, browser fingerprint, or device identity collection: the reference policy remains unverified and the current system has no proven consent/retention model for such collection.

No production data or live bans were changed. PR #32 remains open and unmerged.


## Progress checkpoint — searchable shortcut catalog table (2026-12-07)

- [x] Replace the saved-shortcut card stack with a horizontally scrollable, RTL data table showing shortcut name, saved text, and edit/delete actions.
- [x] Add client-side search across both shortcut name and saved text; filtering only changes the rendered rows and does not mutate the catalog.
- [x] Preserve the existing add/edit/cancel/delete handlers, stable IDs, save endpoint, and server-side `shortcuts_manage` authorization.
- [x] Add a focused navigation regression assertion for the searchable table and retained edit/delete actions.
- [x] Confirm `index.html` and `public/index.html` have identical blob hashes after the UI change.
- [ ] Run Node.js verification and full production-container validation against the exact current PR head; no workflow result has appeared for the latest code commit at this checkpoint.

This is a presentation improvement to an existing catalog, not a new storage/API feature. No chat-send behavior, chat UI, database data, production service, or deployment was changed.


## Progress checkpoint — admin content direction (2026-12-07)

- [x] Trace the actual layout root: `.adminPanel` inherited `direction:rtl`, causing CSS grid/flex layout groups in the selected admin section to begin on the right.
- [x] Set the admin content layout root to LTR so the first grid/flex item begins on the left and subsequent items proceed rightward.
- [x] Preserve RTL direction for Arabic controls and text, including table cells; keep the main admin sidebar buttons and their order unchanged.
- [x] Keep the change scoped to `.overlay.admin > .adminPanel`; the chat overlay and other site views are not targeted.
- [x] Add regression assertions for the LTR admin layout root, RTL Arabic content, RTL table-cell reading, and unchanged left sidebar.
- [x] Confirm `index.html` and `public/index.html` remain byte-identical.
- [x] Exact-head Node.js verification passed: [#47818873104](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/47818873104).
- [x] Exact-head full validation passed: [#47818873112](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/47818873112), including dependency checks, production audit, syntax, regression tests, production container build, and HTTP/Socket.IO smoke test.

This remains a PR-only code change. No merge, deployment, process restart, or live-data mutation was performed.

## Remaining safe work and evidence gates

- [ ] Perform the full phone/staging visual comparison after a staging build is available; CI smoke tests do not prove visual parity on a physical phone.
- [ ] Continue source-to-reference review of every Add-ons action and record exact API/permission/persistence behavior.
- [ ] Keep «كشف الأسماء», «حذف ملفات الخاص», «إعادة تشغيل الدردشة», «تثبيت الحائط», «تثبيت العضويات», «إضافة بنر», «عدد مرات التكرار», and «قواعد البيانات» blocked until their semantics and safe implementation boundaries are evidenced.
- [ ] Resolve the second default-image control from the actual reference label/behavior before adding a new asset type; do not guess whether it is a room image or another default profile image.
- [ ] Recheck the complete PR diff and all required checks before any merge decision. Production release remains separately gated by explicit approval.


## Progress checkpoint — chat-tool catalog normalization (2026-12-07)

- [x] Trace the saved-shortcut and smiley catalog writes through the UI/API route, server validation, permission checks, persistence transaction, and rollback behavior.
- [x] Fix a root validation defect: shortcut-title normalization used an escaped whitespace pattern that did not collapse internal whitespace, allowing visually equivalent titles to bypass duplicate detection.
- [x] Centralize shortcut-title and smiley-shortcut normalization so catalog edits and direct smiley uploads apply the same comparison rules.
- [x] Make smiley upload reject Arabic/Persian digit variants already present in the catalog; on conflict, remove the staged upload and leave the saved catalog unchanged.
- [x] Add regression coverage for internal-whitespace title duplicates and Arabic/Persian digit collisions on upload.
- [x] Confirm index.html and public/index.html remain byte-identical; this change is server-side catalog validation only.
- [ ] Verify Node.js tests and full CI on exact commit 62fb2ee7544604957ee70678280311bd303e4b6c; workflow results had not appeared at the time this checkpoint was written.

No live catalog, production data, deployment, restart, or merge was performed.


## Progress checkpoint — reference default room image

- [x] Re-open the original uploaded video and inspect the site-management section at full source resolution.
- [x] Confirm that the reference has two separate controls: «رفع صورة مستخدم» and «رفع صورة غرفة».
- [x] Trace the existing site-asset API and identify that only logo, login banner, and default user avatar were supported.
- [x] Add a separately persisted defaultRoomImageUrl public setting and allowlisted defaultRoomImage upload/delete asset.
- [x] Preserve the new field through general site-settings saves and publish it through site-settings-changed.
- [x] Add independent upload/delete/preview controls to the site-management UI.
- [x] Apply the room default only when a room has no custom image; retain the configured room image when present.
- [x] Add route and navigation regression coverage for public exposure, upload/delete persistence, cleanup, and room fallback rendering.
- [x] Confirm root/public HTML copies are byte-identical.
- [ ] Verify Node.js and full production-container CI on exact current head dc3025899efe8ff3e12ff634fb3320052294457c.
- [ ] Continue matching every remaining reference button; unresolved destructive/global controls remain blocked until exact semantics and safe test boundaries are established.

This change only adds the missing reference room-image setting. It does not modify room records, overwrite existing room images, merge PR #32, deploy to Deplexo, restart the service, or mutate live data.


## Progress checkpoint — repeat count and backup media closure

- [x] Match the reference «عدد مرات التكرار» field and its default value of 3.
- [x] Replace hard-coded repeat threshold with a validated configurable value (1–10), preserving the current 5-second window and burst limits.
- [x] Apply the same configured repeat threshold to public and private message policy without changing other rate-limit behavior.
- [x] Add a dedicated bots_manage-protected transactional API and preserve the value when older bot-settings forms omit it.
- [x] Add the repeat-count editor to the Add-ons section in the reference order: after backup tools and before the radio link.
- [x] Add route, persistence rollback, permission-revocation, public/private policy and navigation regression tests.
- [x] Extend backup media references to include logoUrl, loginBannerUrl, defaultAvatarUrl and defaultRoomImageUrl under siteSettings; add reference-location coverage.
- [ ] Run final Node.js verification and full production-container CI on the newest documentation head.

The earlier code head dfce7a14a93227a1b16fc01075b1e35407b2cedb passed both Node.js verification and full Validate Rimaz Project (syntax, regression tests, production container build, and HTTP/Socket.IO smoke). The repeat-count code head c32019f76e591f9ead58bb611b075a08900f9dee passed Node.js verification; its full Validate run reached successful tests, container build and smoke but was cancelled when the branch advanced. The newest head after backup-media coverage is awaiting its own exact-head CI run.

No merge, Deplexo deployment, service restart, or live database mutation has been performed.


## CI closeout — reference video slice

- [x] Node.js verification run #609 passed on code head 0f101083213712c4cac588a071555af6177b79e1.
- [x] Validate Rimaz Project run #2908 attempt 2 passed on the same code head, including regression tests, production image build and HTTP/Socket.IO smoke test.
- [x] Latest branch head 07cc97af520a5c53a9383d5def199446e04d37bd adds only a source comment documenting why siteSettings asset URL fields are part of backup references.
- [x] Root and public HTML copies remain byte-identical.
- [ ] Continue the remaining reference actions whose behavior is not yet proven; do not invent semantics for destructive/global controls.

PR #32 remains open and unmerged. No Deplexo deployment, service restart, or live database change occurred.
