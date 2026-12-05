# Repository structure and file ownership

This guide explains why each top-level area exists and which files must remain in place. The goal is a small, predictable repository root without breaking runtime paths or deployment automation.

## Directory map

```text
.
├── .github/
│   ├── dependabot.yml
│   ├── pull_request_template.md
│   └── workflows/
│       └── validate-project.yml
├── docs/
│   ├── audits/
│   ├── operations/
│   └── project/
├── lib/
│   ├── admin/
│   │   ├── ad-campaign-routes.js
│   │   ├── announcement-routes.js
│   │   ├── audit-log-policy.js
│   │   ├── bot-routes.js
│   │   ├── chat-tools-routes.js
│   │   ├── control-center-routes.js
│   │   ├── gift-routes.js
│   │   ├── member-action-routes.js
│   │   ├── member-decoration-routes.js
│   │   ├── member-profile-routes.js
│   │   ├── rank-permission-routes.js
│   │   ├── room-administration-routes.js
│   │   ├── room-moderation-routes.js
│   │   ├── site-settings-routes.js
│   │   ├── subscription-routes.js
│   │   └── welcome-message-routes.js
│   ├── auth/
│   │   ├── entry-routes.js
│   │   ├── login-audit-recorder.js
│   │   ├── logout-route.js
│   │   ├── session-creator.js
│   │   └── session-revoker.js
│   ├── chat/
│   │   ├── bot-commands.js
│   │   ├── disconnect-cleanup-scheduler.js
│   │   ├── message-policy.js
│   │   ├── private-call-signaling.js
│   │   ├── private-call-state.js
│   │   ├── private-conversation-routes.js
│   │   ├── private-media-routes.js
│   │   ├── private-media-tickets.js
│   │   ├── private-message-handler.js
│   │   ├── private-typing.js
│   │   ├── public-message-handlers.js
│   │   ├── public-retention.js
│   │   ├── room-membership.js
│   │   ├── room-microphone-controls.js
│   │   ├── room-runtime.js
│   │   ├── session-disconnect.js
│   │   ├── session-transient-state.js
│   │   ├── socket-message-request-cache.js
│   │   ├── voice-peer-signaling.js
│   │   ├── voice-signal-security.js
│   │   └── wall-routes.js
│   ├── http/
│   │   ├── chat-read-routes.js
│   │   ├── runtime-info-routes.js
│   │   ├── seo-routes.js
│   │   └── static-asset-routes.js
│   ├── persistence/
│   │   ├── database-async-saver.js
│   │   ├── database-snapshot.js
│   │   ├── save-diagnostics.js
│   │   └── transaction-queue.js
│   ├── profile/
│   │   ├── like-routes.js
│   │   ├── member-read-routes.js
│   │   ├── notification-routes.js
│   │   ├── personal-banner-routes.js
│   │   └── self-profile-routes.js
│   ├── backup-media-snapshot.js
│   ├── backup-temp-cleanup.js
│   ├── cgroup-metrics.js
│   ├── client-ip.js
│   ├── data-directory.js
│   ├── durable-file.js
│   ├── json-reader.js
│   ├── json-writer.js
│   ├── login-attempt-limiter.js
│   ├── memory-sampler.js
│   ├── restore-inspector.js
│   ├── smiley-asset-urls.js
│   ├── smiley-catalogue-seed.js
│   └── smiley-integrity.js
├── public/
│   ├── gifts/
│   ├── smileys/
│   └── vip-gifts/
├── scripts/
│   └── chat-integration-smoke.js
├── .dockerignore
├── .editorconfig
├── .gitattributes
├── .gitignore
├── .nvmrc
├── CHANGELOG.md
├── CONTRIBUTING.md
├── Dockerfile
├── README.md
├── data.json                 # tracked warning placeholder
├── google1a84d9d1dec7b85d.html
├── index.html
├── package-lock.json         # exact npm dependency graph
├── package.json
├── server.js
└── verify.js
```

The repository root currently has 16 tracked files. Each has an identified runtime, dependency, editor/Git, documentation, domain-verification, build, test, or audited-release role; the root is intentionally not a dumping ground. Keep these entry points at the root rather than moving them merely to reduce the visible file count. The two HTML entry copies and two domain-verification copies have separate serving/verification roles and must remain synchronized.

## Root files that must not be moved casually

| File | Why it stays at the root |
|---|---|
| `.dockerignore` | Defines the build-context boundary; keeps runtime data, local dependencies, archives, and repository-only files out of Docker builds |
| `.editorconfig` | Shared editor formatting defaults for contributors and tooling |
| `.gitattributes` | Git text/binary and line-ending normalization rules |
| `.gitignore` | Excludes local dependencies, runtime data, secrets, backups, and generated artifacts from Git |
| `.nvmrc` | Canonical Node.js major-version pin consumed by local nvm and CI |
| `CHANGELOG.md` | Chronological record of application and repository changes |
| `CONTRIBUTING.md` | Required branch, validation, review, and data-safety process |
| `README.md` | Project entry point: setup, runtime configuration, layout, and safe workflow |
| `server.js` | Application start command and Docker image expect this path |
| `package.json` | npm and Docker build resolve dependencies from the project root |
| `package-lock.json` | `npm ci` and the production Docker build use this exact dependency graph |
| `index.html` | Main browser entry file; SEO metadata is applied by `lib/http/seo-routes.js` |
| `Dockerfile` | Hosting and CI build from the repository root |
| `verify.js` | Legacy broad regression suite; `npm test` runs it before the focused `node --test` suite |
| `data.json` | Tracked warning placeholder retained for repository/workflow compatibility; it is not production data |
| `google1a84d9d1dec7b85d.html` | Domain verification endpoint; keep it byte-identical to the copy under `public/` |


`public/index.html` is a synchronized fallback copy of the root `index.html`. The regression suite checks that the two copies remain byte-identical.

## Tooling consistency

`.nvmrc` is the single Node.js major-version source for local development and GitHub Actions. `package.json` constrains supported runtime versions, while the Dockerfile uses the matching Node 24 base image. `package-lock.json` records the resolved dependency tree; local development, CI, and Docker use `npm ci` to install it without re-resolving version ranges.

## Persistence and JSON helpers

- `lib/data-directory.js` resolves the persistent database directory and prevents accidental initialization or redirection of an existing hosted member database.
- `lib/json-reader.js` incrementally parses the live database and restore-confirmation file in bounded chunks, with a nesting limit and without allocating a full source-text string.
- `lib/json-writer.js` serializes database snapshots in bounded chunks for durable atomic writes and backup staging.
- `lib/restore-inspector.js` validates staged restore previews from JSON tokens without retaining the full replacement database graph.
- `lib/backup-media-snapshot.js` snapshots only structured references to public uploads using hard links, and fails closed if a referenced file is missing or unsafe.
- `lib/backup-temp-cleanup.js` removes only recognized backup temp artifacts older than seven days after an interrupted export; fresh and unrelated files are preserved.
- `lib/client-ip.js` accepts forwarding headers only when the immediate peer matches explicitly configured trusted proxy CIDRs.
- `lib/login-attempt-limiter.js` provides a bounded, testable failed-login window; the current policy is ten failures per client IP per fifteen minutes in one process.
- `lib/chat/message-policy.js` owns Arabic text normalization, blocked-term matching, public/private message rate limits, and reconnect-aware cleanup of per-session anti-spam windows.
- `lib/chat/private-call-signaling.js` registers private audio/video call offer, answer, rejection, end, and ICE handlers through injected session, permission, media-policy, peer lookup, and timer adapters; it enforces the existing offer/answer contract and the 120-second negotiation lifetime.
- `lib/chat/private-call-state.js` owns pair cancellation, timeout-handle release, and peer notification when a session is replaced or disconnected.
- `lib/chat/private-typing.js` owns authenticated private-typing indicator relays, recipient privacy/ignore/online checks, recipient switching, and bounded three-second timer cleanup through injected dependencies.
- `lib/chat/private-media-tickets.js` owns short-lived private-media ticket creation, same-file reuse, account binding, expiry, and global/per-account capacity limits; HTTP routes consume the store through a narrow interface.
- `lib/chat/private-media-routes.js` owns the three private-media HTTP endpoints, validates safe filenames and storage paths, rechecks message participation for both ticket issuance and playback, and applies private no-store response headers; ticket lifecycle remains in the separate store.
- `lib/persistence/transaction-queue.js` serializes ordered chat mutations and keeps a rejected transaction from poisoning later queued work; domain modules retain ownership of the actual database writes.
- `lib/chat/socket-message-request-cache.js` owns bounded Socket.IO idempotency keys, payload fingerprints, pending-request deduplication, expiry, settled-entry eviction, and session cleanup; socket handlers supply tasks and message scope.
- `lib/chat/public-retention.js` applies public message and wall retention transactionally, restores the previous database roots after a failed save, and only emits deletions/removes media after a durable commit.
- `lib/chat/session-disconnect.js` owns the authenticated Socket.IO disconnect lifecycle, transient call/voice cleanup, duplicate-tab presence suppression, and reconnect-safe session/private-conversation cleanup scheduling.
- `lib/chat/room-runtime.js` owns in-memory room membership and voice-speaker lifecycle. The server supplies socket lookup and event adapters; the service removes stale room buckets, sends peer-left/kicked events, and clears room-scoped negotiations.
- `lib/admin/ad-campaign-routes.js` owns permission-gated campaign listing, upload, scheduling, updates, public-feed filtering, audit rollback, and reference-aware media cleanup after durable deletion.
- `lib/admin/control-center-routes.js` owns the owner/delegated-permission control-center read and module-switch update, including allowlisting, audit rollback, and post-save Socket.IO notification.
- `lib/admin/bot-routes.js` owns permission-checked built-in bot settings reads and writes, including durable-save rollback and update events.
- `lib/admin/welcome-message-routes.js` owns permission-checked welcome-message reads and writes, including bounded validation and durable-save rollback.
- `lib/admin/subscription-routes.js` owns subscription plans, member grants/renewals, cancellation, duplicate-active diagnostics, and durable-save rollback; the shared audit writer remains in the composition root for other admin domains.
- `lib/admin/site-settings-routes.js` owns public settings output and owner/delegated `site_admin` settings reads/writes, retaining module allowlisting, audit logging, rollback, and socket notification.
- `lib/auth/entry-routes.js` owns registration, guest entry, and normal/privileged login HTTP handlers and receives application services through dependency injection.
- `lib/auth/logout-route.js` owns authenticated logout, transactional guest cleanup/rollback, and post-commit reconnect/transient/socket cleanup.
- `lib/http/seo-routes.js` owns public-origin validation, server-rendered homepage metadata, and crawler routes; it receives its filesystem, settings, and logging dependencies from the application composition root.
- `lib/http/static-asset-routes.js` owns public upload, smiley, gift, and VIP-gift static mounts plus compatibility redirects for historical smiley URLs.
- `lib/http/runtime-info-routes.js` owns the authenticated RTC/STUN/TURN configuration and the deliberately limited public online-member projection; both endpoints retain no-store responses.
- `lib/http/chat-read-routes.js` owns authenticated room-history and visible-room-list reads, preserving per-user visibility, account-age filtering, and no-store cache headers.
- `tests/*.test.js` contains focused Node.js unit and route-behavior tests, including private-call signaling/state, private-typing timer/authorization, chat-policy, private-media ticket lifecycle, and private-media HTTP authorization/streaming coverage; `verify.js` remains the legacy broad regression suite while it is being decomposed.
- `lib/cgroup-metrics.js` reads optional cgroup v2 memory/OOM/CPU counters for the owner health panel.
- `scripts/chat-integration-smoke.js` runs authenticated server-side integration checks from CI against the constrained production container.
- Keep persistence helpers separate from `server.js` so file-format and failure behavior can be regression-tested independently.

## Runtime assets

Built-in gifts, smileys, and VIP gifts are served from `public/gifts/`, `public/smileys/`, and `public/vip-gifts/`. The server discovers these files dynamically. Built-in gift IDs are derived from the sorted asset list, so deleting or renaming an apparently duplicate image can shift generated IDs and affect existing catalog references. Do not deduplicate or rename media until the catalog migration and stored references have been verified.

Some files have identical contents but distinct names. Two duplicate pairs are intentional synchronized copies (root/public HTML and Google verification); other identical media files are retained because their filenames participate in dynamic asset discovery.

## Documentation ownership

- `docs/project/`: dated continuation checkpoints; `CHECKPOINT-2026-11-30.md` is the latest recorded reference, while earlier checkpoints are retained as history. `docs/README.md` links the latest checkpoint first.
- `docs/audits/`: security, runtime-resource, and transaction-safety findings.
- `docs/operations/`: release gate and deployment procedures.
- `docs/README.md`: navigation index for maintained documentation.

Keep implementation entry points in the root, application media in `public/`, and non-runtime reports in the appropriate `docs/` category.

## Data and release safety

The full application export contains the database and structured references to public uploads. Transient private messages and their private-media files are intentionally excluded because private conversations are not persisted. An independent persistent-volume backup must be planned separately.

Git history and rollback branches cover tracked repository files only. They do not back up the live Deplexo persistent volume, database, uploads, or private media. Never replace live data with the tracked placeholder or a source archive. Production promotion requires a separately verified volume backup, a restore test, staging smoke tests, and explicit approval.


## Historical tree snapshot before release-artifact migration — 2026-11-27

At this earlier review point, a recursive tree inspection returned 416 entries: 404 tracked file blobs and 12 directory entries. The root then contained 17 files and five directories. These are historical counts from before the release ZIP and standalone archive-audit workflow were removed; see the current-tree section below.

At that earlier review point, the tree had 17 Markdown documentation files. Public assets remain in the three catalog directories and other required `public/` paths. The latest exact tree counts are recorded in the 2026-12-03 final review below.

The latest source/test commit `f60b85fe6f84fd997a500546880c10949a170d46` passed both jobs in Actions run [#45943098064](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/45943098064). The branch tip `4c8309f86c589b4afac04253efb6cb1fc2126971` is the subsequent archive-only commit. See the repository cleanup inventory for the detailed file and duplicate-media classifications.

These counts are a dated snapshot and should be refreshed after structural changes. They do not imply that production data, the Deplexo volume, or live media were inspected.


## Release archive lifecycle — 2026-11-27

The release ZIP is no longer tracked in the repository. It is generated in GitHub Actions runner temporary storage only after explicit dispatch and successful source validation, then uploaded as a downloadable workflow artifact. This keeps the 16-file repository root free of generated binary archives and avoids archive-only Git commits.

The `build-release-archive` job runs only after an explicit `workflow_dispatch` on `main` or an approved maintenance branch, and only after the source-validation job succeeds. It builds the archive outside the repository, checks safe paths and exact tracked-file parity, tests the extracted project, builds the Docker image, and uploads a 30-day Actions artifact. Ordinary pushes do not create ZIP files or binary commits. This process does not promote code to `main` or deploy; integrate application changes through the reviewed pull-request process.

**Dispatch availability prerequisite:** GitHub exposes a manually dispatched workflow only after its workflow file exists on the repository's default branch. At this checkpoint, `main` still contains only the legacy `.github/workflows/unzip-upload.yml`; `validate-project.yml` is present in draft PR #1 and has not been merged. Therefore the new artifact job is configured and validated by source CI, but cannot yet be dispatched from GitHub. After the prerequisite workflow reaches `main` through an approved PR, select the updated maintenance branch when dispatching the artifact build. No merge is performed as part of this cleanup.


## Current tree after release-artifact migration — 2026-11-27

- The root now contains **16 tracked files** and five directories. The generated ZIP is no longer tracked; it is produced in CI temporary storage and uploaded as a 30-day Actions artifact.
- The standalone `audit-rootfix-archive.yml` workflow has been removed because its safety checks now run inside `validate-project.yml`'s artifact job. Only the unified validation/release workflow remains under `.github/workflows/`.
- The tree therefore has **401 tracked file blobs + 12 directory entries = 413 total entries**. The 17 Markdown files and 360 public files are unchanged. The nested duplicate project directory remains absent.
- The exact tree at commit `67f05c8b5cdef080272f1178b98a12b2e6205929` passed Actions run [#45948606723](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/45948606723): dependency verification, JavaScript syntax, full regression suite, production Docker build, and constrained HTTP/Socket.IO smoke all succeeded. The regression suite also checked all repository Markdown relative links. The optional `build-release-archive` job was skipped because this was an ordinary push; the embedded archive build/extraction scripts were syntax-checked and exercised against a synthetic fixture, but the actual GitHub artifact upload still requires an explicit workflow dispatch. No media or live data was changed.


## Latest exact candidate tree validation — 2026-11-27

- Exact head `accd5e8d67b89ba0e5dfcd282f90ec70c951c411` passed [Actions run #45949927455](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/45949927455), including the full regression suite, production Docker build, and constrained HTTP/Socket.IO smoke. The pull-request path filter now explicitly includes `scripts/**` so changes to the integration smoke script also trigger validation.
- Recursive tree: **413 entries = 401 files + 12 directories**, not truncated; root **16 files**; one workflow file; no symlinks; no tracked files larger than 5 MiB; public assets **360**. The ZIP, nested project duplicate, and database dumps are absent.
- The archive artifact job is intentionally skipped on push events. Its first real upload remains blocked until the current safety workflow is updated onto the default branch through the reviewed PR sequence; no merge has been performed.


### Documentation follow-up verification — 2026-11-27

The historical archive and inventory notes were refreshed on exact head `e752b8755b2d3411d7b635ab2db6ede62ac7b243`. Actions run [#45950194769](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/45950194769) passed. A fresh local-link scan across all 17 Markdown files returned zero broken links; no escaped newline formatting remains. Tree counts are unchanged at 413 entries, 401 tracked files, 12 directories, 16 root files, and 360 public assets.



## Exact branch tree review — 2026-12-03

The recursive Git tree for the reviewed candidate head `5fc9be581beb232e6a13cc3e38a0f838f1fb4739` was complete (not truncated): **455 entries = 437 files + 18 directories**. The root contains **16 tracked files**, the documentation tree contains **22 Markdown files**, and `public/` contains **360 files**. No tracked symlinks or files larger than 5 MiB were found.

The only identical-content groups are the intentional synchronized copies `index.html` / `public/index.html` and `google1a84d9d1dec7b85d.html` / `public/google1a84d9d1dec7b85d.html`, plus three media pairs with distinct logical filenames: `public/gifts/hadia-080.png` / `public/gifts/hadia-100.png`, `public/smileys/smiley-018.gif` / `public/smileys/smiley-019.gif`, and `public/smileys/smiley-027.gif` / `public/smileys/smiley-151.gif`. Keep these pairs unless catalog and persisted-reference migration proves deletion safe. The tracked root `data.json` remains the 138-byte warning placeholder, not production data.

No nested duplicate project directory, committed ZIP release archive, symlink, or oversized dump was found. This is a source-tree inspection only; it does not inspect the live hosting volume or prove that runtime data is backed up. See [the exact final review](audits/REPOSITORY-FINAL-REVIEW-2026-12-03.md) for the PR and release-gate status.


## Latest exact candidate tree after chat-service extraction — 2026-12-03

At exact candidate head `1f0e6ed56aa4c5e0316aaa538589eadb6d658276`, the recursive tree is complete (not truncated): **467 entries = 448 files + 19 directories**. The root remains at **16 tracked files**, `public/` remains at **360 files**, and the documentation tree contains **23 Markdown files**. No tracked symlinks or files larger than 5 MiB were found.

Five cohesive services were separated into `lib/` with matching focused tests: Arabic message policy, private-media ticket storage, Socket.IO message-request idempotency, public retention transactions, and FIFO persistence queueing. These are purpose-specific implementation/test pairs, not duplicate project copies or unused files. The root and public asset counts did not increase, and no existing runtime assets were removed.

The exact-head validation is GitHub Actions run [#46981567116](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/46981567116), which passed syntax checks, the complete regression suite, the production Docker build, and the constrained HTTP/Socket.IO smoke test. This still does not replace live-volume backup/restore and staging gates described in the final review.


## Session transient-state extraction — 2026-12-03

`lib/chat/session-transient-state.js` owns cleanup of session-scoped ephemeral state: completed Socket.IO request-cache entries, chat-policy windows, WebRTC signal windows, welcome-delivery flags, and orphan pruning. It receives the live session/socket indexes and collaborators explicitly. It does not delete durable session records, schedule disconnect timers, or perform persistence. Focused behavior tests live in `tests/session-transient-state.test.js`.


## Notification route ownership

`lib/profile/notification-routes.js` owns the three notification HTTP endpoints (`/api/notify`, `/api/notifications`, and `/api/notifications/read`). Its focused regression coverage lives in `tests/notification-routes.test.js`. The module receives authentication, recipient/profile policy, persistence, and delivery adapters from `server.js`; it does not own database or Socket.IO globals.


### Audit log visibility policy

- `lib/admin/audit-log-policy.js` — projects audit entries into a fixed safe shape and exposes target/action/details only when the viewer has the separate `audit_details_view` capability.
- `tests/audit-log-policy.test.js` — verifies redaction, authorized detail visibility, unknown-field exclusion, and non-mutation.


### Rank decoration administration

- `lib/admin/member-decoration-routes.js` — rank artwork catalog, rank chat banners, and per-member decoration HTTP routes.
- `tests/member-decoration-routes.test.js` — route registration, permission separation, and persistence rollback coverage.


### Chat tools administration

- `lib/admin/chat-tools-routes.js` — authenticated chat-tools feed, smiley uploads, and shortcut/smiley catalogue updates.
- `tests/chat-tools-routes.test.js` — permission filtering, route registration, catalogue safety, and persistence rollback.


## Chat media upload boundary

- `lib/chat/media-upload-routes.js` owns the authenticated `POST /api/media` route for private media and wall media.
- The route receives upload validation, storage, permission, recipient, persistence, and event-delivery adapters from the composition root; it does not own the global upload pipeline or database.
- Private media remains ephemeral and protected. If a sender's message reopens a previously hidden conversation, that state is durably committed before delivery, matching private text-message behavior.
- A failed unhide save or transaction queue operation removes the newly moved private media file and does not publish a message.
- `tests/media-upload-routes.test.js` covers route registration, durable conversation reopening, failure cleanup, ephemeral delivery, and wall-media persistence.


## Virtual-account administration

- `lib/admin/virtual-account-policy.js` — bounded, allowlisted virtual-account normalization and validation.
- `lib/admin/virtual-account-routes.js` — dedicated permission-gated transactional CRUD API; safe room choices are returned without exposing unrelated admin data.
- `tests/virtual-account-routes.test.js` — authorization, validation, limits, CRUD, image upload, and rollback coverage.
- `tests/virtual-account-presence.test.js` — safe public projection, offline/disabled filtering, authenticated member-list isolation, and human-count separation.
- The admin sidebar exposes «الوهمي الناطق» directly after members and before moderation; built-in command-bot controls remain separately after announcements. Manual speech is available only for enabled accounts and is labeled «حساب افتراضي» in the message display name; it does not create online presence. The admin panel now uploads, previews, and replaces account images through the existing image validation/durability pipeline, with rollback cleanup and old-image deletion only after the new reference is saved. Online-list presence is exposed as a separate, safe projection in the authenticated member list and public entry-page feed. Only enabled, non-offline virtual accounts are shown; they are visibly labeled and never enter human sessions, member/guest stores, room occupancy, or human online counts. No autonomous/scheduled speech is enabled.


## Chat-filter policy

- The existing Arabic-normalized filter now supports separate allowed, blocked, and monitored phrase lists while retaining the legacy `words` field as a backward-compatible alias for blocked terms.
- Allowed phrases exempt only blocked-term occurrences contained inside the allowed phrase; unrelated blocked occurrences remain blocked. Monitored phrases do not block delivery.
- Monitored matches are recorded with sender, channel, room (public channels only), timestamp, and matched terms; message text and private recipient are not stored. The log is bounded to 200 records and visible only through the `chat_filter_manage` admin dataset.
- The admin filter editor has three separate lists and a monitor log view. Saving is permission-gated and uses the existing transactional persistence path.
- `tests/message-policy.test.js` covers allowlist exceptions and monitored matching; `tests/runtime-info-routes.test.js` covers the updated online response contract.


## Administrative control review — 2026-12-06

- Audited the operational wall controls and confirmed each action is separately permission-gated: stop, restart, clear, and delete one member's posts. Failed persistence restores the previous post list/state; media cleanup occurs only after a successful save and only for removed posts.
- Non-owner administrators cannot delete the site owner's protected wall posts. Updated the confirmation and button wording to disclose this behavior rather than promising a full clear; the owner still sees the full-clear wording.
- Audited the central admin route permission map against the managed backup snapshot module. Found and corrected a shadowed capability boundary: snapshot endpoints now pass the outer `requireAdmin` gate with `backup_manage`, while legacy full backup/restore endpoints remain under `site_admin`.
- Added regression tests for snapshot route mapping and wall clear protection, rollback, media cleanup ordering, and stop/restart broadcasts.
- Inactive-account deletion, global private-media purge, and process restart remain intentionally unimplemented: the current evidence does not establish a safe retention policy or exact intended scope. Existing private-media cleanup remains reference-aware.

- The same route-map review also corrected the full TAR.GZ restore path: `/api/admin/restore/full/preview` and `/confirm` now pass the central `site_admin` gate, matching the module's owner/site-admin authorization instead of falling through to generic `panel_access`.

- The `gifts` site-module switch also suppresses both regular and VIP gift catalogs from the authenticated `/api/chat-tools` projection when disabled; shortcuts and smileys remain available. A focused regression test covers this separation.


## Exact-head CI confirmation — 2026-12-06

- Application-code head `8f128881dcdc6f77e4ae58d2e1f243ed0403abe8` passed Node.js verification workflow #322 and full validation workflow #2620.
- The full suite completed with **513 tests passed, 0 failed**; verification checks, locked dependency-tree validation, production dependency audit (**0 vulnerabilities in the configured production scope**), JavaScript syntax, Docker build, and HTTP/Socket.IO production-container smoke tests all passed.
- Container smoke ran under the configured 128 MiB memory limit; cgroup peak was 78,139,392 bytes and OOM/OOM-kill counters remained zero.
- The repository browser entry files `index.html` and `public/index.html` are byte-identical. This is CI evidence only, not a real-phone visual test or a production deployment.
