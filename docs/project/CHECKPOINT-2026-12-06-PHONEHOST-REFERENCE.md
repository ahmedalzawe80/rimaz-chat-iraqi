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

Draft PR: #30 — https://github.com/ahmedalzawe80/rimaz-chat-iraqi/pull/30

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
- The pull request is draft and not merged. No production deployment or restart has occurred.
- GitHub Actions results for this PR were not available at the time of this checkpoint. Do not claim the full test suite passed until CI runs and succeeds.
- Browser/device visual verification is still required.

## Next steps

1. Obtain CI results for PR #30 and fix any failures before further implementation.
2. Verify the sidebar at phone and desktop widths, including scrolling and permission-filtered tabs.
3. Verify site logo and login banner upload, preview, replacement, deletion, and activation/deactivation from the single `إدارة الموقع` entry, including identity-only delegated roles.
4. Continue comparing the remaining controls in the recording with existing Rimaz routes. Add only genuinely missing, well-defined functionality; do not duplicate working functions.
5. Review bots, backup/restore, maintenance, wall, member, and room tools against the exact video interactions.
6. Keep production release behind explicit approval and a verified persistent-volume backup/restore drill.
