# Admin control research and implementation plan — 2026-12-09

## Scope and evidence hierarchy

This document supplements the frame-by-frame audit of `SVID_20261206_143509_1.mp4` in `ADMIN-REFERENCE-VIDEO-COMPARISON-2026-12-08.md`.

Use evidence in this order:

1. The supplied recording establishes visible labels, control order, layout, and any behavior actually demonstrated by a click.
2. Rimaz source code establishes the current data model, API contract, authorization, persistence, and runtime behavior.
3. Official security and platform documentation establishes safe implementation constraints.
4. Comparable chat products are terminology clues only. They do not prove the reference system's quota units, reset periods, or backend semantics.

A control is not complete merely because a button is visible. It is complete only when its permission, validation, server-side action, persistence, error path, and regression test are verified.

## Research findings that affect implementation

### 1. Rank permissions and administrative actions

Use least privilege: each administrative role should receive only the actions required for its duties. Permissions should be checked at the server/API boundary, not only by hiding controls in the browser. Maintain individual accountability for administrative actions.

Sources:
- NIST, *Generally Accepted Principles and Practices for Securing Information Technology Systems*, logical access control and least privilege: https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=890092
- Canadian Centre for Cyber Security, *Security considerations for your website*, application/business-logic and data-layer access control, role-to-function matrices, and testing: https://www.cyber.gc.ca/en/guidance/security-considerations-your-website-itsm60005
- ENISA, *Technical implementation guidance on cybersecurity risk management measures*, access-right records and logs for grant/change/revoke events: https://www.enisa.europa.eu/sites/default/files/2025-06/ENISA_Technical_implementation_guidance_on_cybersecurity_risk_management_measures_version_1.0.pdf

Implementation consequences:
- Keep independent permissions for view, edit, clear, restore, and destructive actions.
- Re-check authorization inside the server route and, where queued/transactional work exists, immediately before mutation.
- Record actor, action, target, timestamp, and outcome for sensitive administrative changes.
- Preserve an audit marker when clearing an audit history so the clear itself remains accountable.
- Test both allowed and denied access, including permission revocation between request queueing and mutation.

### 2. Browser, operating-system, and device identification

The HTTP User-Agent is supplied by the client and can be changed. It is suitable for coarse compatibility classification and display, but it is not a trustworthy device identity or proof of a user's actual browser/OS. Browser fingerprinting can expose additional signals but creates privacy and accuracy risks and should not be introduced casually.

Sources:
- W3C, *Mitigating Browser Fingerprinting in Web Specifications*: https://www.w3.org/TR/fingerprinting-guidance/
- RFC 9110, section 17.13, browser fingerprinting and User-Agent information: https://httpwg.org/specs/rfc9110.html#section-17.13
- OWASP AppSensor Guide, user-agent changes as a possible signal rather than conclusive identity evidence: https://wiki.owasp.org/images/0/02/Owasp-appsensor-guide-v2.pdf

Implementation consequences:
- Keep browser/OS allowlists explicitly labelled as User-Agent classification, not device authentication.
- Define behavior for unknown, missing, and malformed User-Agent values.
- Do not create a permanent device-ban identity from User-Agent alone.
- Do not collect high-entropy fingerprint attributes unless the owner approves a documented purpose, retention period, and privacy policy.
- A device/IP/country restriction table needs an explicit record type, scope, expiry semantics, and matching rules before implementation.

### 3. VPN and proxy detection

A browser-only check cannot reliably prove VPN use. IP reputation and network-provider intelligence can identify known VPN, proxy, Tor, or datacenter addresses, but may miss residential/mobile proxies and can produce false positives. Some users legitimately use VPNs for privacy.

Sources:
- SEON documentation, VPN/proxy detection via IP intelligence and device fingerprinting, including limitations for residential/mobile proxies: https://docs.seon.io/knowledge-base/device-fingerprinting/residential-proxy-and-vpn-detection
- IPQualityScore, proxy detection best practices and the effect of additional request context: https://www.ipqualityscore.com/documentation/proxy-detection-api/best-practices

Implementation consequences:
- The reference itself displays VPN as «غير مثبت»; do not turn this into a fake on/off detector.
- If VPN intelligence is later approved, make it an optional server-side risk signal with provider attribution, lookup timestamp, confidence/result category, outage handling, and a review/false-positive policy.
- Never hard-block solely because a heuristic says VPN; support an observe/warn/review mode before enforcement.
- Do not commit API keys or provider credentials to the repository.

### 4. Express/Node.js administrative endpoints

Administrative endpoints must preserve secure authentication, authorization, input validation, and production-safe error handling. Do not weaken security controls to make a maintenance button easier to implement.

Source:
- Express/Node.js web server security spec and audit guidance: https://github.com/openai/skills/blob/main/skills/.curated/security-best-practices/references/javascript-express-web-server-security.md
- MDN, Express deployment and production security considerations: https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Server-side/Express_Nodejs/deployment

Implementation consequences:
- No shell execution or process-kill endpoint for «إعادة تشغيل الدردشة».
- Prefer existing, tested service operations over duplicate routes.
- Use bounded inputs, explicit confirmation for destructive operations, transactional persistence/rollback where possible, and safe error messages.
- Backup restore remains a preview-then-confirm operation; never auto-restore merely because a file was uploaded.

## Per-control decision register

| Video control | Research/code decision | Required evidence before implementation |
|---|---|---|
| حذف سجل الدخول | Existing login-history clear route; keep its independent authorization and confirmation | Test deletion scope, audit trail, and behavior after clearing |
| حذف سجل الحالات | Do not alias to admin audit history or member profile status | Identify the exact stored status-history collection and retention semantics |
| حذف الفلتر | Implemented in PR #37 as disabling the filter and clearing allow/block/monitor rule lists while retaining monitor log | Verify transaction rollback, permission denial, and subsequent filter behavior |
| مسح سجل كشف الأسماء | Keep deferred | Identify what “كشف الأسماء/النكات” records and how it is generated; no guessed device correlation |
| حذف ملفات الخاص | Keep deferred | Define whether it means expired orphan files, all private media, or selected records; prove reference-safe cleanup and recovery policy |
| حذف الحائط | Existing wall clear is related but not automatically identical | Confirm owner-post handling and exact target scope from the reference interaction |
| إعادة تشغيل الدردشة | Do not expose process restart through the chat UI | Confirm whether reference means browser refresh, socket reconnect, or a managed service restart |
| تثبيت الحائط | Keep separate from room pinning | Define the pinned object, ordering, maximum count, permission, and unpin behavior |
| تثبيت العضويات | Keep separate from wall and room pinning | Define which membership list, whether it persists, and how it affects ordering/display |
| إعادة الاتصال | Existing member-specific reconnect is not proof of the reference's maintenance action | Confirm whether the reference action is global, selected-member, or client refresh |
| إضافة بنر | Existing banner manager | Confirm banner target and scope; retain current permission and upload validation |
| إنشاء نسخة احتياطية | Existing database/full backup flows | Verify inclusion/exclusion manifest, integrity, and download authorization |
| استعادة آخر نسخة احتياطية | Existing preview/validation/explicit confirmation is safer than one-click restore | Verify managed snapshot selection and recovery rollback; no automatic restore |
| عدد مرات التكرار | Existing server-enforced public-room repeat setting is only a partial mapping | Confirm whether reference applies to public chat, private chat, per-user, and exact time window |
| رابط الإذاعة | Existing validated HTTP(S) site setting/player | Confirm whether “ربط” saves URL, tests stream reachability, or immediately starts playback |
| قواعد البيانات / database_state | Do not invent a database mutation action | Determine whether the screen is a read-only status/count display or a control; define displayed counters and source |

## Work order for PR #37

1. Re-run and inspect all CI checks on the exact PR head after each code change.
2. Finish safe, evidenced mismatches first: maintenance order/layout, visible database diagnostics if the video supports read-only values, and verified mapping of existing actions.
3. For each action, add route-level tests for owner/admin permission, denied access, invalid input, persistence, and failure rollback.
4. Implement ambiguous or destructive actions only after their data scope and semantics are established.
5. Keep root `index.html` and `public/index.html` synchronized and assert byte equality.
6. Verify the full-width panel and left-to-right content transition on an actual narrow mobile viewport before merge.
7. Do not merge or deploy until the PR head checks pass and the visual acceptance review is complete.

## Current status

This is a research/decision document, not a claim that deferred controls have been implemented. The source video remains authoritative for appearance; Rimaz's code and tests remain authoritative for actual behavior. Any unresolved semantics must remain explicitly unresolved rather than being replaced with guessed behavior.


## Follow-up security audit — permission payload shape (2026-12-09)

A source-level review of `lib/admin/rank-permission-routes.js` found that both rank-permission and per-account-permission update handlers previously converted any non-array or missing `permissions` value into an empty array. A malformed or incomplete request could therefore be interpreted as an intentional "remove every permission" operation.

The handlers now reject a missing, null, string, or object-valued permission collection with HTTP 400 before entering the persistence transaction. An actual empty array remains valid when an authorized administrator intentionally clears a permission set. The account inheritance operation remains explicit through `inherit: true` and is not conflated with malformed permission data.

Regression coverage verifies that malformed collections cannot erase an existing rank permission list or replace an existing account override, and that no persistence call or update event occurs on rejection. This follows OWASP Authorization guidance to validate permissions on every request, enforce authorization server-side, deny by default, and test authorization rules: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html.

Commit: `ffd7e02` (route validation), followed by `d008b7e` (regression tests).


## Production-container concurrency finding — homepage rendering memory (2026-12-09)

The PR validation workflow passed dependency installation, vulnerability audit, JavaScript syntax checks, regression tests, production image build, and the authenticated HTTP/Socket.IO integration smoke test. Its final constrained-container concurrency phase failed: parallel homepage and media requests caused connections to reset while the app restarted inside the 128 MiB / 0.25 CPU container.

The homepage handler was rereading the full, large `index.html`, rewriting SEO metadata, and allocating a fresh response string for every request. This work was repeated even when all visitors received identical SEO settings. The handler now caches a single rendered UTF-8 Buffer keyed by the SEO-relevant settings and serves that shared immutable buffer; a settings change invalidates and rebuilds the cached representation. This removes repeated full-file reads, transformations, and per-request copies while preserving dynamic SEO updates and no-store response headers.

Regression coverage verifies one read/render across repeated requests, shared-buffer reuse, and cache invalidation when saved SEO settings change.

Commits: `5ba175a` (implementation), `e1271b1` (tests).


## Admin audit concurrency correction (2026-12-09)

A review of the successful-write audit middleware found a race: each request captured the audit array identity, length and first ID before completion. If another administrator's request committed an audit entry first, the later request saw the changed array and silently skipped its own event. This meant simultaneous admin actions could be missing from the «الحالات» table even though both actions succeeded.

The middleware now appends each completed successful write to the latest audit collection from inside the existing serialized persistence transaction. It no longer rejects a valid event because another request wrote first. The dedicated DELETE `/api/admin/audit-logs` endpoint is excluded from generic logging because it already writes its own durable clear marker transactionally. Save failures still restore the previous collection.

Added unit tests for successive concurrent-writer commits, newest-first ordering, the 500-entry retention bound, and recovery from invalid prior data.

Commits: `e35774b` (middleware), `0780b5c` (store helper), `7f9c861` (tests).


## Numeric rank quotas — external comparison, not source-code proof (2026-12-09)

The reference frame around 00:50 shows numeric fields labelled «الطرد», «الإعلانات», «أقصى حد للغرف الثابتة», and «الهدايا». A public subscription/permissions comparison at https://chat6.iraq7.net/sub/index.htm explicitly describes daily counts for chat expulsions, room expulsions, gift sends, bans, and announcements across subscription levels. This supports interpreting at least expulsions, gifts, and announcements as daily quotas in a comparable Arabic chat platform, but it does not prove the exact `sahr.gq` implementation or the counter key/reset policy. The fixed-room field is a concurrent maximum, not a daily counter. Before implementation, define whether quota usage is per acting account or per rank, use the Baghdad calendar day consistently, reserve/commit counters atomically with the underlying action, and cover rollback on failed persistence. Do not expose editable numeric fields until the server enforces them.


## Follow-up — quota implementation and reference defaults (2026-12-09)

The prior decision to defer numeric quotas is superseded after inspecting the full permission-editor frames and comparing Arabic chat subscription descriptions. The implemented fields are `kickDaily`, `announcementsDaily`, `fixedRooms`, and `giftsDaily`. The first, second, and fourth are daily per-account quotas; the fixed-room field is a concurrent per-account pin cap. The comparison site at https://chat6.iraq7.net/sub/index.htm describes daily action counts and fixed-room pin counts; https://www.ta3rf.com/subscriptions.html lists the same class of rank actions. These are terminology/units cross-checks, not proof of the reference site's private implementation. Rimaz uses an explicit account attribution (`pinnedBy`) for fixed rooms and Baghdad local-day keys for daily counters.

The reference's «إدارة الموقع» frames show these like thresholds: name/status 100; private chat 2000; avatar 10; microphone 5000; notifications 7000; private media 90000; room messages 8; wall posts 10; wall media 500. Rimaz's fallback defaults now match those values while preserving any explicit existing database configuration. Daily-message interval remains 5 minutes and wall-post interval remains 0 as shown.

«كشف النكات» research points to account/membership counts associated with a member and device (https://www.iraqiachat.net/vip-membership.html; https://www.shfaq.net/vip.html). PR37 now implements a narrower, disclosed browser-profile correlation: a random UUID is stored in localStorage and only its SHA-256 hash is persisted with successful login events. It does not use IP/User-Agent matching or hardware fingerprinting. The dedicated `member_nicknames_view` permission, higher-rank protection, and hidden/ghost-session restrictions are enforced. The evidence is a shared browser profile, not proof of a shared physical device or person. History is bounded by the 1000-event login-history cap; the separate maintenance clear-log action and an explicit opt-in control remain unimplemented. «الغرف الممتلئة والمغلقة» needs a direct interaction to establish whether it means viewing all room states or a separate list/action. VPN blocking remains explicitly «غير مثبت» in the video and in Rimaz; no unsupported VPN detector was added.

## Quota enforcement audit — room kick bypass closed (2026-12-09)

A route-by-route audit found that the daily `kickDaily` quota was already consumed by the global-kick and some member-card actions, but two room-kick entry points could bypass it: `POST /api/admin/kick` and `action: "kick"` on `POST /api/admin/member-action`. Both now reserve the same per-account Baghdad-day quota inside the serialized chat-persistence transaction, durably save the reservation before disconnecting the target, recheck the delegated `kick_room` permission in the transaction, return HTTP 429 when exhausted, and roll the reservation back if persistence fails. The owner remains unlimited through the existing policy. The server now injects the same quota policy into the room-moderation route module.

Regression tests cover both room-kick routes, quota exhaustion, and persistence rollback; the room moderation test also confirms the target remains connected when the quota write fails. This closes the bypass without changing the existing room removal behavior or permission catalog.

The full validation workflow then exposed a separate integration-test setup defect: its guest peer had zero likes while the default private-chat threshold is 2,000. The smoke fixture now grants the peer 2,000 likes using the owner-authorized production member-action route. It does not lower or bypass the production threshold.

Implementation commits: `bf71202` (room moderation), `ca085ba` (server dependency injection), `8141149` (member-card route), `e38ea5f` / `a563582` (regression tests), `182b14b` (integration fixture).


## Follow-up — restricted-room entry and nickname disclosure (2026-12-09)

The permission «الغرف الممتلئة والمغلقة» is implemented as `room_access_restricted`: it bypasses only password-lock and capacity rejection during room join. It does not bypass global/room bans, disabled voice rooms, or room-specific like thresholds. This interpretation is consistent with comparable chat subscription descriptions of «الدخول للغرف المغلقة» (https://chat6.iraq7.net/sub/index.htm).

Public chat subscription descriptions explain «كشف النكات» as revealing the number of accounts/memberships associated with a member and device (https://www.shfaq.net/subscriptions). PR37 now supplies a transparent random browser-scoped identifier, stores only its SHA-256 hash, and exposes matches only through `member_nicknames_view` with rank protections. This is not a hardware fingerprint and does not use IP/User-Agent as an identity key. It can be cleared or changed by clearing browser storage or switching browsers; a shared browser profile can represent multiple people. The separate name-detection log/clear action and explicit opt-in control remain pending.

## Follow-up — external meaning check for «كشف النكات» and permission boundary review (2026-12-10)

Public Arabic chat-platform references were checked after the reference-video review:

- https://shfaq.com/subscriptions describes «كشف النكات» as «معرفة عدد عضويات العضو والجهاز».
- https://hejaz.chat/subscriptions repeats the same definition: «كشف النكات / معرفة عدد عضويات العضو والجهاز».
- https://elifessa.com/ exposes the same member-card action vocabulary, including «كشف النكات», «البنر», and a separate «أدوات إدارية» entry. Its announcement dialog also shows «إعلان خاص للسوابر؟», but the public page does not establish the server-side audience semantics.
- Searches for an instructional YouTube video matching the exact filter-monitor permission label did not return a reliable, directly relevant demonstration. General moderation/filter documentation does not establish the legacy chat panel's permission contract.

Code reinspection on the PR #37 branch confirms that «كشف النكات» is already implemented end to end:
- The member-card action calls `showMemberNicknames()` and GET `/api/admin/member-nicknames/:name`.
- The response groups successful member/guest logins by a random browser-scoped identifier, returns linked account names/types/last-seen times and counts, and explicitly warns that this is not a hardware fingerprint or proof of one physical device/person.
- The dedicated `member_nicknames_view` permission, higher-rank target protections, and hidden/ghost-session restrictions are enforced.
- The separate maintenance action «مسح سجل كشف الأسماء» is also already wired to `clearMemberNicknameRevealLog()`, its own `member_nicknames_log_clear` permission, and DELETE `/api/admin/member-nickname-reveal-log`. It clears only reveal-operation audit entries and preserves login history. Earlier notes in this document saying the maintenance clear action was pending are superseded by the current branch implementation.
- An explicit user opt-in control for browser correlation is not present. Do not add one or change collection semantics solely from competitor pages; the video does not show such a control.

The video permission editor visibly distinguishes «فلتر» from «فلتر المراقبة». Current Rimaz routes store allowed, blocked and monitored word lists plus a monitor log, but the permission catalogue currently exposes `chat_filter_manage` only. The public references found do not define whether «فلتر المراقبة» means read-only access to monitored terms/logs, permission to add monitored terms, permission to clear the log, or a combination. Keep this mismatch open; do not create a separate permission until a source demonstration or owner clarification establishes its scope.

No implementation change was made from these external comparisons. They clarify terminology only; they do not prove the reference site's private backend behavior.

## Follow-up — announcement audience checkbox cross-site check (2026-12-10)

Additional public chat pages were checked for the announcement dialog wording:
- https://campaigns.chat4g.com/ shows «إعلان خاص للسوابر؟» beside an announcement input and send action.
- https://abo-arish.com/ shows the same checkbox in its announcement dialog.
- https://farahchat.com/ and https://chatjawaly.com/ also expose the same checkbox wording and send action.
- https://www.sawalfna.com/ shows the same checkbox in an announcement composer that also exposes separate «إعلان» and «استفتاء» modes.

This cross-site repetition supports the practical reading that the checkbox changes the announcement audience to super members/subscribers rather than merely changing its visual style. It does not establish the exact rank IDs included in «السوابر», whether site staff/owners are included, whether guests are excluded, or whether the action bypasses normal announcement quotas. These details remain unverified and must not be inferred from a label alone.

PR #37 currently sends a timed text announcement and has no `superOnly` audience field or server-side recipient filter. Keep the checkbox out of Rimaz until its rank audience and quota/authorization behavior are confirmed from the actual reference system or owner-provided explanation.
## Follow-up — member-card «البنر» action and filter-monitor scope (2026-12-10)

### Member-card «البنر»
The video label «البنر» is mapped in the current UI to `openMemberProfileAdminReference(name)`. Despite the label, this dialog is not an image-banner uploader: its first operation selects one of the seven fixed ranks, accepts a duration in days (0 means permanent), and calls POST `/api/admin/rank` with `{name, rank, durationDays}`. The server requires `rank_assign`, protects the site owner and higher-ranked targets, prevents non-owners from granting a rank containing permissions they do not themselves hold, records rank audit data, and persists the granted rank and expiry. The `none` rank value removes the additional rank assignment. The dialog also contains the other profile operations documented separately. Do not rename or replace this legacy label without owner approval; document the actual behavior to prevent confusion with the separate personal-banner and rank-banner image features.

### Filter monitor permission
Targeted searches for the exact Arabic permission label «فلتر المراقبة» did not locate a reliable matching tutorial or public implementation of this legacy chat control. Discourse's official Watched Words reference describes a different product's moderation feature and its actions, not Rimaz's permission model: https://meta.discourse.org/t/watched-words-reference-guide/241735. It therefore cannot be used to infer whether the reference checkbox means viewing monitor logs, adding monitored terms, clearing the log, or all of these.
Current Rimaz implementation uses `chat_filter_manage` for editing allowed/blocked/monitored word lists, enabling/disabling the filter, deleting filter rules, and clearing the monitor log. The UI also presents monitor-log clearing as a separate operation with a separate confirmation, but it still uses that same permission. No new `chat_filter_monitor` permission has been added; scope remains unresolved pending a direct reference-system demonstration or owner clarification.

No application code was changed in this follow-up; only this audit note was updated.
## Follow-up — cross-site confirmation of rank duration and distinction between banner actions (2026-12-10)

Freshly indexed public chat pages were inspected, including https://sahr0.com/zawiya-chat, https://chatjawaly.com/, https://farahchat.com/, and https://abo-arish.com/. Their member administration panels expose a «المجموعة» selector, «المدة بالأيام», and a save action, consistent with the Rimaz member-card «البنر» dialog's rank/group assignment and duration behavior. This corroborates the duration-based rank/group assignment pattern but does not prove identical rank identifiers, permission rules, or server implementation.

The same pages distinguish several concepts in their UI vocabulary: «الصورة» / «الغلاف» / «بنر الحالة» / «الإطار» / «البنر». Thus the word «البنر» alone is ambiguous across chat platforms. In Rimaz, the exact member-card code path is authoritative for this button: it opens rank/group assignment, not the personal banner image uploader or the separate rank-banner artwork manager. Preserve the code-defined distinction.

Sources: https://sahr0.com/zawiya-chat ; https://chatjawaly.com/ ; https://farahchat.com/ ; https://abo-arish.com/ .
## Follow-up — maintenance controls and remaining reference-only gaps (2026-12-10)

### Verified current maintenance behavior
- «حذف الفلتر» confirms, disables the filter, empties allowed/blocked/monitored lists, and deliberately preserves the monitor log. The separate «مسح سجل كلمات المراقبة» action clears only `monitorLog` and preserves filter rules. Both currently require `chat_filter_manage`.
- «حذف منشورات الحائط» confirms and calls the wall-control route. The server-side wall policy protects the site owner's posts from non-owner deletion; it does not delete chat messages or member accounts. Separate stop/restart operations change wall availability.
- «حذف سجل الدخول» confirms and clears login-history entries; the route also records the administrative clear action in the audit log.
- «تصفير اللايكات» is a separate member operation with confirmation; it resets only the selected member's likes.
- The repeat-count editor is not a generic message repeater. It reads and updates `bots.antiSpam.repeatLimit`, accepts integer values 1–20, and requires `bots_manage`. The input remains disabled until the stored value loads successfully.
- Backup snapshot UI exposes create, download, delete, and a preview/confirmation flow before restore. Snapshot documentation warns that backups can contain account data and password hashes; do not treat restore/delete as casual maintenance actions.

### Video controls not currently evidenced as implemented in Rimaz
- The video shows «حذف الملفات الخاصة» and a database table with per-row controls. No corresponding «private files» delete control or matching action was found in the current `index.html` review. Do not add a destructive endpoint without establishing exactly which private files are targeted and whether references/retention rules apply.
- The video shows a domain selector with `sahr.gq` in site settings. The current Rimaz site-settings form and `/api/admin/site-settings` route handle site identity, theme, media, intervals, quotas, modules and radio URL, but no domain selector/domain-switch endpoint was found. Searches for the literal `sahr.gq` and Arabic chat-domain selection did not identify reliable provider documentation. This may be a host/account-level domain selection rather than a site preference; keep unresolved.
- The video shows additional controls such as pinned wall/status, memberships, reconnect, add bot, and database row operations. Each requires a separate route/permission/data-model audit before claiming parity or implementing it.

No destructive maintenance operation, domain change, or private-file deletion behavior was added in this follow-up.

## Security contract clarification — owner-supplied site JavaScript (2026-12-10)

A source recheck found that the prior audit wording saying administrator-supplied JavaScript was intentionally excluded is inaccurate for the current PR head. The current implementation does expose this field:

- The site-settings editor renders the JavaScript textarea only when the authenticated client is the site owner.
- `PUT /api/admin/site-settings` independently enforces owner-only writes and caps the value at 12,000 characters.
- `GET /api/public/settings` includes the stored `customJavaScript` value in the public response.
- The public page's `loadPublicSiteSettings()` creates a script element and inserts that code into the document head. Therefore the stored code executes in the browser context of every visitor/member loading the page; it is not sandboxed and is not restricted to the owner's own browser.
- The UI warning accurately says the script runs in all visitor and member browsers and that only the owner may edit it.

This matches the presence of the programmer-only field in the reference video, but it is a high-trust site-owner capability with broad client-side impact. A compromised owner account or unsafe pasted script can affect every site visitor and potentially access data available to that page context. The owner-only write check is an authorization boundary, not a sandbox or execution safety guarantee.

Do not describe the feature as absent, and do not silently remove it because the reference shows it. Any future hardening/removal decision must be explicit and tested against the intended customization requirement. Candidate mitigations (such as a deliberate enable/disable gate, strong owner-session protections, audited changes, and a separately sandboxed extension mechanism) require a separate design decision; a sandboxed iframe would not be a drop-in replacement if the code expects direct access to the chat page DOM.

No application code or production data was changed in this clarification.
## Follow-up — maintenance terminology and action-scope audit (2026-12-10)

A further source-level pass resolves several of the previously grouped maintenance questions:

- The admin navigation labels are distinct: «السجل» opens /api/admin/login-history and is gated by site_admin; «الحالات» opens the admin audit log at /api/admin/audit-logs and is gated by audit_view. Therefore «الحالات» is not the member profile-status field or a general status-history feed.
- Clearing «الحالات» calls DELETE /api/admin/audit-logs, requires audit_clear, and replaces the visible entries with a durable audit marker describing the clear. Clearing «السجل» calls DELETE /api/admin/login-history, requires site_admin, clears login-history records, and the successful-write audit middleware records the administrative action separately. These two histories must not be merged.
- member_reconnect is a member-card action for a named, currently online non-owner member. It posts to /api/admin/member-reconnect/:name and requests reconnection of that member's active session(s). No global reconnect-all endpoint or generic chat restart action was found. This is not equivalent to restarting the server or chat.
- bots_manage controls the integrated chat-bot settings endpoint /api/admin/bots: welcome, anti-spam, games, stats, and admin-command bot configuration. It does not create an arbitrary bot account.
- virtual_accounts_manage controls a separate virtual-account lifecycle: create, edit, enable/disable, upload image, manually send a message, and delete. Virtual accounts use speechMode: manual in the creation/update route and are not the same feature as the integrated bot settings. Do not map a generic reference-video «إضافة بوت» control to either implementation without confirming which behavior the reference intends.
- room_pin is implemented for pinning/unpinning rooms, with the fixed-room quota and pinnedBy attribution. It does not pin wall posts, member profiles, or subscriptions. The member-status editor is a separate profile operation; no matching wall-pin or member-pin route was found in this audit.
- Subscription plans and member subscriptions have their own management routes, but that does not establish a «تثبيت العضويات» operation. No membership-pin action or data field was found.

The reference-only gaps remain unresolved where the source does not establish the exact action: global reconnect/restart, wall or member pinning, membership pinning, and the intended meaning of «إضافة بوت». No application code or production data was changed in this follow-up.
## Follow-up — exact maintenance controls in the reference video (2026-12-10)

Reopened the user-provided reference video and inspected the maintenance screen around 00:78–00:82. The visible controls are explicitly distinct: «حذف سجل الدخول», «حذف الحالات», «حذف الفلتر», «مسح سجل كشف الأسماء», «حذف ملفات الخاص», «حذف الحائط», «إعادة تشغيل الدردشة», «تثبيت الحائط» (shown as «مثبت»), «تثبيت العضويات» (shown as «غير مثبت»), «إعادة الاتصال» (shown as «مفعل»), «إطفاء بنر» (shown as «مفعل»), create backup, restore last backup, repeat count, radio URL, and a database table with per-row delete/add controls.

Source comparison and safe conclusions:
- «حذف سجل الدخول» maps to Rimaz's dedicated login-history clear route and is not the same as clearing admin operations.
- «حذف الحالات» is visually distinct from «حذف سجل الدخول». The current Rimaz navigation label «الحالات» opens the admin operations audit log, and the existing clear action deletes those audit rows while retaining a clear-event marker. This is a plausible correspondence, but the video does not show the button being clicked or the resulting data, so the exact legacy semantics remain unconfirmed.
- «مسح سجل كشف الأسماء» has a matching dedicated Rimaz route, DELETE /api/admin/member-nickname-reveal-log, gated by the separate member_nicknames_log_clear permission. It clears only the reveal log, not login history or member accounts.
- «حذف الحائط» corresponds to the wall clear operation; the current route also has a distinct delete-user operation. Neither deletes private conversations or member accounts. Owner posts are protected from deletion by non-owners.
- «حذف ملفات الخاص» has no matching bulk deletion action. Current private-media routes authorize streaming against private-message ownership and expose individual protected media, while reference integrity cleanup removes an upload only when it is no longer referenced. Do not add a bulk delete until the target set, retention policy, and message-reference behavior are established.
- «إعادة تشغيل الدردشة» is a distinct global control in the video. Current wall stop/restart only changes wall availability; member_reconnect targets a named online member. Neither is a chat/server restart. No matching global chat restart route was identified.
- «تثبيت الحائط» and «تثبيت العضويات» are separate controls from the room_pin capability. Current room_pin applies only to rooms; no wall pin or membership pin endpoint/data field was identified. The screenshot alone does not establish what item is pinned or how unpinning/ordering works.
- The video shows «إعادة الاتصال» and «إطفاء بنر» with enabled-state labels. The global-looking reconnect control remains unresolved: a per-member reconnect action does not establish global scope. The banner mapping is now supported by adjacent source frames: at 00:76 the reference shows the main site banner upload in Site identity, then at 00:78–00:80 Maintenance shows «إطفاء بنر» with «مفعل». Rimaz has the matching `loginBannerEnabled` state, `/api/admin/site-assets/banner-state` route, and «تفعيل البنر الرئيسي لصفحة الدخول» checkbox. PR #37 therefore maps the maintenance toggle to that existing main login-page banner state, under `site_identity_manage`; it does not map it to rank banners or personal member banners. The independent `chat_banners_manage` shortcut remains separate.
- The database table's per-row delete/add controls are visible, but the screenshot does not identify the table's entity type, persistence model, constraints, or intended add/delete semantics. The current health/database panel is read-only diagnostics, not a row editor.
- The repeat count and radio URL are separate settings. The current repeat count is the anti-spam repeatLimit (1–20); the radio URL is a site setting. Neither should be conflated with a generic message repeater or a radio streaming service implementation without checking the precise UI event and route.

These controls remain reference-only where their action scope is not established. No destructive endpoint, global restart/reconnect, wall/member pin, membership pin, or database-row editor was added. The main login-page banner toggle and compact managed-backup controls were implemented separately in PR #37 using existing application contracts; see ADMIN-REFERENCE-VIDEO-COMPARISON-2026-12-08.md. No production data was changed.

## External terminology cross-check — restart, reconnect, and banner (2026-12-10)

Searches were run in Arabic and English, including targeted YouTube-domain searches. No YouTube tutorial matching the supplied legacy maintenance screen was found.

Useful but non-authoritative comparisons:
- An old Arabic chat-hosting forum post describes «إعادة تشغيل الدردشة» as adding a Restart command to the chat's main menu. It does not establish that the action restarts the server process or disconnects all users: https://vb.ma7room.com/t170887.html
- The English EZChat admin-controls reference lists «Reconnect» as deprecated and separately lists «Refresh All Clients», «Pause Chat», and «Stop Chat». This demonstrates that similarly named controls can have materially different scopes; it is not the same product and does not define Rimaz's legacy button: https://github-wiki-see.page/m/nevadex/ezchat/wiki/Admin-Controls
- Arabic searches for «تثبيت الحائط» and «تثبيت العضويات», and English searches for wall/member pin controls and database-row editors, did not locate a reliable source matching this reference. The database_state table's row entity and add/delete semantics therefore remain unverified.

These comparisons are terminology clues only. The exact reference video and Rimaz route/state contracts remain the implementation authority. No global restart, global reconnect, wall/member pin, private-file bulk purge, or database-row mutation has been implemented.


## Reconciliation with implemented maintenance mappings (2026-12-10)

The main login-page banner toggle is implemented from the adjacent Site identity banner evidence and the existing loginBannerEnabled route. The backup panel is implemented as a compact view over Rimaz's managed snapshots; «استعادة آخر نسخة احتياطي» opens a preview and still requires the established confirmation flow. The database_state grid is not treated as arbitrary live database rows. The unresolved actions remain global restart/reconnect, wall pin, membership pin, private-file bulk deletion, and the unidentified row add/delete semantics shown in the legacy table.


## External cross-site terminology research — 2026-12-11

The user explicitly authorized broader research across public search results, Arabic chat sites, developer references, and YouTube. The following pages were inspected as independent terminology evidence. They are not the private Phone Host admin implementation and must not override the supplied video or Rimaz's route contracts.

### Confirmed terminology clues

1. **«كشف النكات» means nickname/account-name disclosure, not jokes.**
   - The public Iraqi chat page at https://iraqi-k.com/ lists «كشف النكات» as a member-card action alongside private chat, gifts, banner, kick, ban, report, and mute.
   - https://sahr0.com/liqa-chat exposes the same member-card action and separately shows group assignment with a duration in days.
   - https://chat6.iraq7.net/sub/index.htm labels the entitlement «كشف الاسماء (النكات)» in its subscription comparison.
   - This supports the Arabic terminology and feature family. It does not establish whether the legacy feature correlates accounts by browser, device, IP, or another source, nor what evidence columns or privacy restrictions it uses.
   - Rimaz's implementation is explicitly browser-profile scoped: random browser-local UUID, hashed server-side; it does not claim physical-device or human identity. Preserve that limitation in the UI and audit log.

2. **Rank quota names have concrete analogues, but the exact quota granularity still needs video matching.**
   - https://chat6.iraq7.net/sub/index.htm lists «عدد الطرد من الدردشة في اليوم», «عدد الطرد من الغرف في اليوم», «عدد إرسال الهدايا في اليوم», «عدد الإعلانات في اليوم», and «عدد تثبيت الغرف».
   - https://www.iraqiachat.net/vip-membership.html independently lists «كشف النكات» as a membership entitlement.
   - This supports interpreting numeric rank fields as capability limits/counts rather than arbitrary durations. It also warns that some systems separate global-chat kicks from room kicks. Do not silently split or merge Rimaz's current kick quota until the exact video label/field count and intended operation are matched.
   - «عدد تثبيت الغرف» is a room quota and is not evidence for the separate maintenance controls «تثبيت الحائط» or «تثبيت العضويات».

3. **Member-card controls are separate operations.**
   - The public page at https://iraqi-k.com/ shows «كشف النكات», «البنر», «طرد من الغرفه», «طرد باند», «تبليغ», and «اسكات» as distinct actions.
   - https://sahr0.com/liqa-chat shows group selection and «المدة بالأيام» as a distinct profile-management flow.
   - These pages corroborate vocabulary and separation only. Their exact role hierarchy, rank IDs, authorization, duration expiry, and persistence are not proof of Rimaz's behavior.

### Research limitations and implementation decision

- Targeted searches for the exact phrases «تثبيت الحائط», «تثبيت العضويات», «حذف ملفات الخاص», and «إعادة الاتصال» did not find a reliable source demonstrating the legacy action's exact effect.
- Targeted YouTube-domain searches did not return a tutorial matching the supplied Phone Host maintenance panel. A public page that merely contains the label is not a click-through demonstration.
- No matching documentation was found for the reference database table's row type, constraints, or add/delete semantics.
- Therefore no global restart/reconnect, wall pin, membership pin, private-file bulk purge, or arbitrary database-row editor is authorized by this terminology research. These require a direct reference interaction, schema evidence, or an owner-provided definition.
- The reference video and Rimaz source remain authoritative. Public comparison sites are corroboration, not a specification.

### Current source-code reconciliation

- `lib/admin/member-nickname-reveal-routes.js` contains a dedicated `DELETE /api/admin/member-nickname-reveal-log` endpoint. It is owner/permission gated by `member_nicknames_log_clear`, transactionally clears only the reveal log, restores the prior array on save failure, and does not delete login history or member accounts.
- The member-card reveal endpoint writes a bounded reveal audit record before returning results; a failed audit write prevents disclosure.
- The maintenance UI calls the dedicated clear endpoint after an explicit confirmation. This item is not an outstanding missing backend function.
- `lib/chat/wall-routes.js` implements wall stop/restart/clear/delete-user, but has no wall-post pin field or wall-pin route. The existing `room_pin` capability only pins rooms.
- No member-presence pin field/action or membership pin route was identified.
- The current health/database panel is deliberately read-only; it is not a general database row editor.

No application code or production data was changed by this research update.


## Exact maintenance controls visible in the supplied video — frame review 00:80–00:82 and 01:40–01:43

The video shows the following controls in the «إضافات» maintenance pane. This section records the observed labels/statuses separately from what Rimaz's source actually implements.

| Video label | Source-backed meaning / current Rimaz behavior | Decision |
|---|---|---|
| «حذف ملفات الخاص» | The server stores private uploads under `private-media`. Startup currently purges transient private message history and private-media files. There is no equivalent admin HTTP endpoint. | Do not expose startup purge as a live button without defining whether it should delete only media bytes, message records, or both; deleting referenced files would break private messages. |
| «حذف الحائط» | `POST /api/admin/wall/control` with `action: clear` clears wall posts under `wall_clear`, preserves owner posts for non-owners, persists transactionally, and retires removed media after commit. | Existing implementation is the closest source-backed match; verify the button invokes this action and displays the removed count. |
| «إعادة تشغيل الدردشة» | The application has a client socket event `admin-force-reconnect` that disconnects/reconnects a browser, and a per-member admin reconnect route. It has no route that restarts the Node process or asks the hosting supervisor to restart it. | Do not call a client reconnect a server restart. A real process restart requires an explicit Deplexo control-plane contract. |
| «تثبيت الحائط» (status «مثبت») | No wall-post pin field or wall-pin route exists. `room_pin` applies only to fixed rooms. | Unresolved; do not map room pin to wall pin. Need reference click result and target scope. |
| «تثبيت العضويات» (status «غير مثبت») | No member-list/membership pin state or route was identified. | Unresolved; need the exact target (membership tab, member record, or subscription listing) before implementation. |
| «إعادة الاتصال» (status «مفعل») | The existing `member_reconnect` action reconnects one named member's online sessions. The video shows a global maintenance control with a status, not a selected member. | Do not treat the per-member action as the global control. Determine whether this is a global feature toggle or a command to reconnect every connected client. |
| «إطفاء بنر» (status «مفعل») | The current maintenance button toggles the main login banner through `/api/admin/site-assets/banner-state`, separate from personal/rank/chat banners. | Implemented and correctly scoped. |
| «إنشاء نسخة احتياطي» / «استعادة آخر نسخة احتياطية» | Managed snapshots are created in a separate durable directory; restore is previewed and confirmed through the existing restore flow. The snapshot table exposes ID, database, and state with per-snapshot actions. | Implemented. Keep restore preview/confirmation; never silently replace live data. |
| «عدد مرات التكرار» (video value 3) | `antiSpam.repeatLimit` controls the number of identical public-room messages accepted consecutively within the five-second anti-spam window. Valid values are 1–20. The separate seven-message rate cap still applies. | Implemented; this is an anti-repeat threshold, not a count of how many times to repeat an automation. |
| «إذاعة الراديو» | `radioStationUrl` is validated as an HTTP(S) URL without embedded credentials, persisted in site settings, and exposed to the public player. | Implemented. |
| «قواعد البيانات» table | The video shows an ID/database/state grid with dated rows and plus/trash controls, visually separate from the backup create/restore buttons. The frame does not demonstrate what those row controls do or prove that the rows are managed backup snapshots. Rimaz has a managed snapshot store, but that existing feature is not sufficient evidence that it matches this grid. | Unresolved. Keep the grid's row actions unmapped until a reference click-through or matching legacy data model is available. Do not wire the plus/trash controls to snapshot create/delete/restore based on appearance alone. |

### Cross-check sources

- `server.js`: startup-only private history/media purge; the `admin-force-reconnect` socket event; no host process restart API.
- `lib/chat/wall-routes.js`: wall `clear` action and owner-post protection.
- `lib/admin/room-administration-routes.js`: `pinned` is a room property, with `room_pin` quota/permission; not a wall or membership pin.
- `lib/admin/site-settings-routes.js`: validated radio URL and site settings persistence.
- `lib/chat/message-policy.js`: repeat threshold is applied to identical public-room messages in a five-second window, independently of the seven-message cap.
- `lib/admin/backup-snapshot-routes.js` and `lib/admin/backup-snapshot-store.js`: durable managed snapshots and staged deletion/rollback.
- `index.html`: maintenance login-banner toggle and per-member reconnect control.

### External terminology cross-check

A public Iraqi chat subscription description at https://www.iraq7.net/rules2/ describes «حذف الحائط» as deleting member wall posts, «حذف صورة العضو», «حذف الرسائل العامة», «إعلانات», and «اسكات العضو» as separate moderator capabilities. It supports interpreting «حذف الحائط» as wall-post cleanup, but does not establish the exact permissions, target protections, or UI sequence for the video. A modern Arabic chat feature catalog at https://vorzyx.com/ar/chat-plans/ describes wall-post pinning separately from member moderation, which supports keeping wall pin separate from room pin; it is only terminology corroboration, not the legacy control's specification.

No production data or application code was changed by this evidence-mapping update.


## New public-reference evidence — member-card «اسكات الحائط» (2026-12-11)

Search results for multiple live Arabic chat sites on the same family of hosted chat interfaces expose a member-card action labelled «اسكات الحائط» separately from the ordinary «اسكات» action. The extracted UI also exposes a separate modal/field labelled «مدة الإسكات». Examples:

- https://sahr0.com/notifications-chat — member card lists «اسكات» and «اسكات الحائط» separately; its moderation UI exposes «مدة الإسكات».
- https://sahr0.com/voice-sessions-chat — the same separate member-card actions and duration modal are present.
- https://www.shfaq.net/ — the same member-card action pair is visible.
- https://7j11j.com/ — member actions include «اسكات الحائط» and «اسكات البنر» as distinct controls.
- https://madahost.online/ — the member card includes «اسكات الحائط» and «اسكات البنر» separately.

This establishes that «اسكات الحائط» is not the ordinary room/chat mute and must not reuse `mute_room`. Its intended capability is to restrict the target member's wall activity, and the source UI indicates a duration is associated with the moderation flow. The indexed pages do **not** expose the duration unit, valid range, expiry behavior, whether it blocks text only or all media, or whether an administrator can revoke it early. Rimaz currently has no `wall_mute` permission, no wall-mute expiry field, and no server-side wall-post enforcement for this action.

Implementation decision: add it as a distinct member moderation capability only after the duration unit/range and wall activity scope are established from the reference interaction or owner confirmation. Do not silently alias it to `mute_room`, and do not make the browser alone enforce it. A correct implementation must persist an expiry, enforce it in `POST /api/wall` before media/text creation, reject unauthorized attempts server-side, handle expiry without per-request write amplification, and test both text and media paths plus save failure/permission revocation.


## Direct frame verification — maintenance database grid (2026-12-11)

The supplied recording was reopened at 00:78 and 00:80 at full frame resolution. The visible grid is distinct from the two backup buttons immediately above it:

- The heading reads «قواعد البيانات».
- The grid headers are `ID`, `database`, and `state`.
- Two visible rows are `#0` with date `10-10-2022` and `#1` with date `10-11-2022`.
- Each row has a red trash-can control and a blue plus control.
- A separate line below the grid reads «عدد المستخدمين: 3».
- The «إنشاء نسخة احتياطي» and «استعادة آخر نسخة احتياطي» buttons are separate controls above the grid; the visual does not prove that the grid rows are managed backup snapshots.

The frame establishes the row labels, dates, controls, and displayed user count only. It does not show a click on either row control, identify what the dates represent, or establish whether the plus action adds a database, opens details, restores a state, or performs another operation. Do not map the plus/trash controls to backup create/restore/delete without a demonstrated result and a matching data model. The existing read-only `database_state` health card is not yet a verified functional match for this legacy grid.
