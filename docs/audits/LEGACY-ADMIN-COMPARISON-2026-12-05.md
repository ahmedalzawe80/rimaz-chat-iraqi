# Legacy Phone Host admin-panel comparison — 2026-12-05

Scope: compare the two supplied legacy Phone Host recordings against the current Rimaz admin UI and server routes on `admin-panel-structural-refactor`. This is a feature audit, not a mandate to copy the legacy layout or unsafe implementation details.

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
| Site title / description / keywords | Current site settings persist site name, tagline, notice, registration/guest flags, and modules. No metadata title/description/keywords editor was found in the audited route/UI. | Partial; metadata fields missing |
| Theme/content colors | Profile colors exist for individual profiles; no equivalent global theme/content color editor was found in the site-settings route. | Missing in audited site settings |
| Arbitrary JavaScript field | Not implemented. | Intentionally excluded: executing arbitrary admin-supplied JS is an avoidable stored-XSS/security risk |
| Backup / restore history | Database JSON and full TAR.GZ backup generation exist. JSON restore has preview/confirmation safeguards. The current restore UI accepts JSON; full TAR.GZ archive restore and a user-facing snapshot history manager were not found. | Partial; full archive restore/history remain gaps |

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
| Admin-assigned external/member banner | Added in this PR as a separate `profile.adminBanner` field, with upload/removal routes, owner/higher-rank protection, its own `member_banner_manage` permission, and controls in the active member profile. It takes precedence over the member's own banner and rank banner without overwriting either. | Implemented in PR #29; not merged. No expiry control was added because the recording evidence reviewed so far did not establish an expiry workflow. |
| Disable/enable private chat for one member | Added by PR #29 as a dedicated route and independent permission. | Present in PR #29; not merged |
| Disable/enable notifications for one member | Added by PR #29 as a dedicated route and independent permission. Current audit found notification suppression is not yet comprehensive across every notification type. | Partial in PR #29; broaden enforcement before calling global |
| Change member password | No corresponding action in the active member profile UI or audited admin routes was found. | Missing in audited paths; design secure owner/admin reset flow before adding |
| Lock/unlock a member account | No dedicated member lock/unlock action was found in the active member profile UI or audited member routes. Room lock is a separate capability. | Missing in audited paths |
| Force reconnect / disconnect a member session | Ordinary disconnect/reconnect lifecycle exists, but no explicit target-member reconnect control was found in the audited admin profile actions. | Missing in audited paths |
| Member announcement/notice | A direct notice flow exists separately from the profile action grid. | Present, different location |
| Font size / profile media styling | Name and color styling and avatar deletion exist; a complete per-member font-size control was not found in the audited active profile flow. | Partial; verify before implementing |

## Navigation and layout corrections

- Rimaz uses horizontal admin tabs rather than the legacy vertical sidebar. This is a layout difference, not a missing capability.
- The current active member profile action grid already groups moderation, gifts, avatar deletion, IP lookup, wall deletion, VIP, profile color, private-chat preferences, and notification preferences. Do not add duplicate legacy buttons when a working route already exists.
- Rank assignment, room move, and custom decoration are forms below the action rows, not missing buttons. Keep their existing permission gates and relative tab order.
- PR #29 adds the bot tab after announcements, separate private-chat / notification permissions, and a dedicated admin-assigned member banner without reordering the existing tabs.

## Non-regression constraints

- Do not change message count, private-message count, or online counter.
- Do not replace working modern Rimaz workflows merely to imitate legacy styling.
- Every new admin action must have a dedicated rank permission, be hidden when disabled, and be independently enforced by the server.
- Preserve owner and higher-rank protections, transactional persistence/rollback, and uploaded-file cleanup.
- Do not deploy or merge this audit batch without explicit approval.
