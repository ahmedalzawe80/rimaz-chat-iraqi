# Legacy maintenance controls — evidence review (2026-12-06)

## Scope

This note records a source- and research-based review of four unresolved controls visible in the Phone Host reference maintenance panel. It is not authorization to introduce new tracking, destructive actions, or production changes.

Repository branch: `feature/phonehost-reference-structural-fixes`  
Reviewed application head before this documentation commit: `526834a11c4a8596c3d8c0d34de9b84def6c6555`

## Findings

| Reference control | Evidence found | Current Rimaz mapping | Confidence / decision |
|---|---|---|---|
| كشف النكات | Comparable Iraqi chat pages expose it as a member-card account-correlation panel. The inspected `iraq2.net` page shows columns for name, type, status, rank, match reason, source, IP, fingerprint, and device; it does not expose the matching logic or example result rows. | Rimaz has a separate `member_ip` capability and privacy-reduced login audit. No device fingerprint collection or account-correlation engine was found in the inspected source. | Confirmed as a correlation panel, but exact matching algorithm, evidence provenance, permission policy, and privacy/retention model remain unverified. Do not build raw IP/device fingerprint collection or identity matching from the label alone. Keep it unimplemented until a click-through reference or documented contract is available. |
| تثبيت الحائط | The reference video shows a control with this label, but the available comparable web evidence did not establish its behavior. | `lib/chat/wall-routes.js` supports stop, restart, clear, and delete-user. Wall posts have no pinned field or pin/unpin endpoint in the inspected route. | Unmapped. Do not alias it to room pinning or wall clear. |
| تثبيت العضويات | The reference video shows a separate control, but web research did not find a reliable definition. | `lib/chat/presence-service.js` builds online-member projections without a pin state or pin action. The only confirmed pin feature is room pinning, which sorts pinned rooms before unpinned rooms. | Unmapped. Do not assume it means sorting members, locking members, or pinning member cards. |
| عدد مرات التكرار (reference value: 3) | The numeric value aligns with existing anti-spam behavior. | `lib/chat/message-policy.js` uses `ROOM_REPEAT_LIMIT = 3` and `PRIVATE_REPEAT_LIMIT = 3`, with a 5-second window. It permits the first three identical messages and blocks the fourth; public anti-spam also has a separate seven-message window limit. The admin bot settings expose an anti-spam on/off switch but no repeat-count field. | Strong candidate: configurable identical-message threshold. Exact scope (public only or public + private), whether 3 means allowed repeats or trigger count, and the reference control's permission/location are not proven. Do not change the policy until the UI semantics are matched. |

## Relevant source-level observations

- `lib/chat/wall-routes.js`: the admin wall action allowlist is exactly `stop`, `restart`, `clear`, and `delete-user`; each has its own permission. Clear preserves owner posts for non-owner admins and only retires media after persistence succeeds.
- `lib/chat/presence-service.js`: pinned sorting is applied to the room list, not to the online-member list.
- `lib/chat/message-policy.js`: repeated-message counters are per session, reset after five seconds, and independently maintained for public and private messages.
- `lib/auth/login-audit-recorder.js`: login history stores privacy-reduced IP values. No device fingerprint is created there.
- `lib/admin/bot-routes.js` and the admin UI: the existing bot settings route is protected by `bots_manage`; the current anti-spam setting is a boolean only.

## External comparison sources

These are independent, publicly accessible chat sites and are used only as terminology/context clues, not as proof of the Phone Host implementation:

- https://iraq2.net/ — inspected «كشف النكات» panel labels include match reason, source, IP, fingerprint, and device.
- https://iraqi-k.com/ — «كشف النكات» appears among member-card actions.
- https://www.iraq3.net/subs — lists «كشف النكات» separately from «تغيير نكات الأعضاء والزوار».
- https://chat6.iraq7.net/sub/index.htm — uses the label «كشف الاسماء (النكات)».
- https://doublegram.com/help-center/captcha/antiflood — describes repeated-message detection as a configurable repeat-count threshold (general anti-flood context, not the legacy product's specification).

## Next safe steps

1. Compare the exact control-center screen and surrounding interactions in the supplied Phone Host recording, especially whether the repeat-count input is grouped with anti-spam settings and which message channels it affects.
2. If the repeat-count semantics are confirmed, expose one bounded server-validated setting through the existing admin anti-spam configuration rather than creating a duplicate anti-spam system. Add tests for bounds, persistence rollback, permission denial, and both public/private behavior according to the confirmed scope.
3. Keep «كشف النكات» deferred until the original system's matching rules and privacy model are verified. Prefer privacy-minimized correlation and a dedicated permission if ever approved; do not collect raw device fingerprints or expose raw IP by default.
4. Keep wall/member pinning deferred until their exact data model and visible effect are confirmed.
5. No merge, deployment, production restart, or production-data mutation is authorized by this research note.


## CI follow-up

After the documentation commit was pushed, GitHub Actions reported both workflows for commit `3fe50e8cac4d6d9867d18ec4ffd3e322faf25d67` as completed successfully:
- Node.js verification — success.
- Validate Rimaz Project — success.

This confirms the documentation-only head passed the repository's configured checks. No application source was changed in that commit.
