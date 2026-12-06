# Architecture and module boundaries

## Purpose

This document records the current application boundaries and the rules for continuing the two-phase modernization. It distinguishes implemented modules from planned work; it is not a claim that the legacy application has already been fully decomposed.

## Current runtime

- Node.js 24 is the supported runtime.
- Express owns HTTP middleware and API routes.
- Socket.IO owns real-time chat, room, voice, and call signaling.
- `server.js` remains the application composition root for runtime setup, persistence orchestration, and route/socket registration; viewer-aware presence policy and online projections are owned by `lib/chat/presence-service.js`.
- `index.html` is the browser entry point. `public/index.html` is a synchronized fallback copy and must remain byte-identical.
- Runtime database and uploaded media belong under the configured persistent `DATA_DIR`, never in the source tree.

## Implemented module boundaries

| Module | Responsibility | Boundary |
|---|---|---|
| `lib/auth/entry-routes.js` | Registration, guest entry, normal login, and privileged login HTTP handlers | Receives application services through explicit dependencies, uses the shared login-attempt limiter, and revokes a created session if durable login-event recording fails; does not import the server entry point |
| `lib/auth/session-creator.js` | Create authenticated sessions and persist them asynchronously | Receives session/database maps, ID generation, member-number lookup, clock, cleanup schedulers, persistence, and logger; rolls back both in-memory and durable session maps and restores delayed private cleanup if saving fails |
| `lib/auth/session-revoker.js` | Revoke a session created during an uncommitted login flow | Removes the session immediately, persists asynchronously, schedules durable retry on failure, and delays private cleanup until durable removal succeeds |
| `lib/auth/login-audit-recorder.js` | Record bounded login audit events with privacy-preserving IP data | Receives database, persistence, IP resolver, ID generator, clock, and logger; rolls back history on persistence failure |
| `lib/auth/logout-route.js` | Authenticated logout and guest-session cleanup | Receives session, database, persistence, reconnect/transient cleanup, socket, and private-conversation adapters; restores session/guest/profile/wall-read/presence state on failed persistence and performs cleanup only after durable success |
| `lib/admin/member-profile-routes.js` | Administrative member profile styling, status, likes/points, and avatar removal | Keeps owner/hierarchy protection, field and permission validation, durable-save rollback, post-commit Socket.IO events, and reference-aware avatar cleanup behind explicit dependencies |
| `lib/admin/member-action-routes.js` | Consolidated member-card moderation and award actions: global kick/ban, room kick/ban/mute, likes, VIP, and gifts | Injects the audited admin guard, rank/owner checks, room/session maps, notification, persistence, and Socket.IO adapters; commits durable changes before side effects and restores previous maps/profile fields on save failure |
| `lib/admin/gift-routes.js` | Administrative gift send/delete, animated GIF catalogue upload/deletion, and manual VIP grant/revoke | Receives authorization, profile, upload, persistence, and Socket.IO adapters; validates animated GIF frame structure, preserves rank/owner protection, rolls back profile/catalogue state on failed saves, and removes uploads only after durable catalogue deletion |
| `lib/admin/announcement-routes.js` | Administrative broadcast publication, announcement deletion, and message deletion | Receives publication/scheduling, persistence, media cleanup, and Socket.IO adapters; schedules only after publication succeeds, restores message state on failed saves, and performs media cleanup/events only after durable deletion |
| `lib/admin/ad-campaign-routes.js` | Campaign listing, uploads, scheduling, updates, and public feed | Receives upload middleware, audit and persistence services; preserves `ads_manage`, rollback, schedule filtering, and reference-aware cleanup after commit |
| `lib/admin/control-center-routes.js` | Permission-gated control-center reads and module-switch updates | Receives the module allowlist, audit writer, persistence transaction, and Socket.IO emitter; preserves boolean normalization, rollback, and post-save notifications |
| `lib/admin/bot-routes.js` | Read and update built-in bot settings | Receives authorization, persistence, normalization, and Socket.IO dependencies; preserves rollback and event behavior |
| `lib/admin/welcome-message-routes.js` | Read and update the configurable welcome-message list | Receives the exact permission guard, ID generator, and persistence services; rejects malformed message-list payloads to protect saved configuration, and preserves rollback |
| `lib/admin/subscription-routes.js` | Subscription plans, member grants/renewals, and cancellation | Receives account, profile, permission, audit, and persistence services; preserves VIP linkage, exact-record cancellation, audit rollback, and transaction behavior |
| `lib/admin/site-settings-routes.js` | Public site settings plus owner/delegated-admin site settings reads and writes | Keeps `site_admin` authorization, known-module allowlisting, audit history, durable-save rollback, and update events |
| `lib/admin/room-administration-routes.js` |
| `lib/profile/personal-banner-routes.js` |
| `lib/profile/self-profile-routes.js` | Self-service profile edits, ignore list, and avatar lifecycle | Receives auth, profile persistence, image upload, owner/likes eligibility, and media-cleanup adapters; validates fields before mutation and restores profile/avatar state on failed commits |
| `lib/profile/personal-banner-routes.js` | Permission-gated personal banner upload and deletion | Receives auth, permission, image-validation, persistence, reference-aware media cleanup, and profile-broadcast adapters; restores profile state on failed saves and cleans media only after commit |
| `lib/profile/notification-routes.js` | Notice sending, notification feed, and read-all HTTP endpoints | Receives auth, recipient eligibility/privacy, account/profile, persistence, and event-delivery adapters; preserves owner privacy override, creation-time feed filtering, no-store responses, and rollback on failed read-state saves |
| `lib/profile/like-routes.js` | Member like, admin grant-like, and permission-gated reset-like endpoints | Receives account/owner guards, ten-second member rate limit, serialized durable writes, profile/notification adapters, and Socket.IO event emitter; restores both like counts and rate-limit timestamps on failed saves and emits only after commit |
| `lib/profile/member-read-routes.js` | Authenticated application-state and member-directory reads | Receives profile, visibility, presence, rank, and persistence adapters; preserves guest-entry status persistence, hidden-session filtering, online-only guests, rank ordering, and response projections |
| `lib/admin/room-moderation-routes.js` | Room mute, ban, unmute, unban, and kick actions | Receives hierarchy/owner guards, transaction persistence, active socket lookup, and room-runtime adapters; restores moderation lists on failed saves and applies live socket effects only after durable commits | Public room creation and admin room CRUD, locks, and images | Receives authorization, persistence, upload, media-cleanup, and runtime adapters; preserves permission checks, rollback, owner checks before multipart parsing, and post-commit cleanup |
| `lib/admin/rank-permission-routes.js` | Rank-level and per-account permission administration | Preserves owner protection, delegated `permission_manage` checks, privilege caps, overrides/inheritance, rollback, and update events |
| `lib/chat/public-message-handlers.js` | Public room-message HTTP fallback and Socket.IO send handler | Shares one message-payload factory across both transports; receives session membership, moderation/filter/anti-spam, bot-command, durable message-queue, room-emitter, and metadata adapters; preserves bot-command status parity and acknowledgement only after durable save |
| `lib/chat/private-conversation-routes.js` | Private conversation history, read receipts, hide/delete, and contacts HTTP endpoints | Receives authentication, account/profile enrichment, online presence, private-chat module policy, and persistence/media-cleanup adapters; keeps two-party history filtering, bounded read/hide maps, rollback on failed saves, and post-commit reference-aware media cleanup |
| `lib/chat/private-message-handler.js` | Authenticated Socket.IO private text-message handling | Receives session validation, module and ban policy, recipient privacy/ignore/presence checks, anti-spam, transient conversation storage, idempotent response, and media-cleanup adapters; commits hidden-conversation reopening before delivery, bounds history to 5,000 messages, and cleans only evicted media after retention |
| `lib/chat/private-media-routes.js` | Private media tickets and authenticated/ticket-bound media streaming | Receives authentication, message-ownership checks, ticket storage, and filesystem adapters; revalidates access at issue and stream time and keeps private no-store headers |
| `lib/chat/wall-routes.js` | Existing wall feed, read markers, posts, likes, and admin controls | Receives auth, persistence, rank-protection, media-cleanup, and Socket.IO dependencies; preserves API paths and event contracts |
| `lib/chat/message-policy.js` | Arabic chat-filter normalization, blocked-term matching, public/private anti-spam windows, and session cleanup | Receives filter/settings readers, clock, and optional window maps; owns no Express, Socket.IO, database, or filesystem state |
| `lib/chat/presence-service.js` | Viewer-aware online presence, hidden/ghost visibility, room counts, and live-state projections | Receives session/socket indexes, room data, profile/permission readers, and socket emitters; keeps room-password fields private and owns no server globals |
| `lib/chat/private-call-signaling.js` | Private audio/video call offer, answer, rejection, end, and ICE relay handlers | Receives session authorization, module policy, media eligibility, peer maps, rate-limit/SDP/ICE validators, and timer adapters; preserves caller-only media threshold, recipient revalidation, room-mic waiting behavior, and the hard 120-second negotiation lifetime |
| `lib/chat/private-call-state.js` | Active private-call pair cleanup | Cancels timeout handles, clears pair state idempotently, and notifies the remaining peer on session cleanup; receives the pair map and socket lookup adapter |
| `lib/chat/private-typing.js` | Authenticated private-chat typing indicator relay | Receives session/module checks, recipient lookup, privacy/ignore policy, socket event adapter, and timer adapters; owns recipient switching and the three-second expiry without importing database or server globals |
| `lib/chat/room-microphone-controls.js` | Voice-room mic seat requests and lowering | Receives current-session/module checks, room settings, eligibility policy, room/member/speaker maps, profile adapters, and voice-state emitter; preserves seat occupancy, room capacity, fixed likes gate, and existing Socket.IO events |
| `lib/chat/room-membership.js` | Authenticated room join, room move, and explicit leave Socket.IO handlers | Receives session/room authorization, capacity and ban policies, socket/session indexes, presence/history/welcome adapters, and room-runtime cleanup; preserves event ordering, duplicate-account presence suppression, and reconnect replacement semantics |
| `lib/chat/session-disconnect.js` | Authenticated Socket.IO disconnect lifecycle | Receives session/socket indexes, call and voice state maps, presence/persistence adapters, and reconnect-cleanup schedulers; ignores superseded sockets, releases transient state, suppresses duplicate-tab leave notices, and preserves the reconnect grace period |
| `lib/chat/bot-commands.js` | Built-in chat bot command parsing and response dispatch | Receives bot settings, user/profile/statistics read models, permission checks, and room event/message adapters; preserves command aliases, bounded announcement text, and shared HTTP/Socket.IO behavior |
| `lib/chat/private-media-tickets.js` | Short-lived private-media playback tickets with filename/account binding and global/per-account capacity limits | Receives cryptographic randomness, clock, TTL and capacity policy; exposes an in-memory ticket store without HTTP or filesystem access |
| `lib/chat/private-media-routes.js` | Private-media ticket issuance, authenticated media access, and ticketed playback HTTP routes | Receives Express, session authentication, private-chat module state, database access, media directory/filesystem, and the ticket store; rechecks conversation membership on every access |
| `lib/persistence/transaction-queue.js` | FIFO serialization for chat mutations that must commit in order | Isolates queue ordering and rejection recovery from the database writer and route handlers; work functions remain owned by their domain modules |
| `lib/chat/socket-message-request-cache.js` | Bounded Socket.IO message idempotency, payload fingerprints, in-flight deduplication, and session cleanup | Receives the session index, hash function, clock, latency recorder, and limits; owns no socket or database globals |
| `lib/chat/public-retention.js` | 12-hour public message/wall retention, rollback on failed durable save, and post-commit event/media cleanup | Receives database, save, event, media-cleanup, clock and logger dependencies; does not own the persistence queue or live server |
| `lib/chat/session-transient-state.js` | Session-scoped ephemeral cleanup for completed message requests, chat anti-spam state, WebRTC rate windows, welcome flags, and orphan pruning | Receives session indexes, disconnect timers, policy and request-cache adapters; never deletes durable session records or owns socket/database lifecycle |
| `lib/chat/room-runtime.js` | Room-scoped socket membership, voice speaker state, peer-left notifications, and deleted-room runtime cleanup | Receives room/session maps and socket/event adapters; does not own the database, Socket.IO server, or timers |
| `lib/chat/voice-peer-signaling.js` | Room WebRTC offer, answer, and ICE relay authorization | Registers three socket events with injected session, room, rate-limit, validation, pair-capacity, and socket adapters; owns no global maps or timers |
| `lib/http/seo-routes.js` | Public origin validation, server-rendered homepage metadata, robots.txt, and sitemap.xml | Receives filesystem, site settings, and logger dependencies; does not import the server entry point |
| `lib/http/static-asset-routes.js` | Built-in smiley, gift, VIP-gift, and upload static routes plus legacy smiley URL aliases | Receives Express middleware, filesystem, root, and upload directory dependencies; preserves cache policies and public URLs |
| `lib/login-attempt-limiter.js` | Bounded failed-login windows | Pure in-memory policy with an injectable clock; no Express, filesystem, or database dependency |
| `lib/client-ip.js` | Resolve client IP under an explicit trusted-proxy policy | No knowledge of application accounts or sessions |
| `lib/json-reader.js`, `lib/json-writer.js` | Bounded JSON read/write primitives | File-format and streaming helpers kept independent from route handlers |
| `lib/data-directory.js` | Resolve and validate persistent data paths | Owns path policy, not business rules |
| `lib/backup-media-snapshot.js`, `lib/backup-temp-cleanup.js`, `lib/restore-inspector.js` | Backup and restore support | Own backup artifacts and validation; never treat Git-tracked placeholder data as live data |
| `lib/cgroup-metrics.js`, `lib/memory-sampler.js` | Runtime resource diagnostics | Read-only diagnostics; not a substitute for provider monitoring |

## Authentication policy

- Normal and privileged login routes share the same failed-attempt guard.
- The current in-process policy blocks an IP after ten failed attempts in a fifteen-minute window and returns HTTP 429 with `Retry-After`.
- Successful authentication clears that IP's failure window.
- Password hashing and verification use asynchronous bcrypt APIs on registration and login paths.
- Registration reserves the normalized account key before asynchronous password hashing; owner-name aliases share a single process-local bootstrap reservation to prevent same-process duplicate creation races. Multi-instance deployments still require a shared uniqueness/locking mechanism.
- Privileged login still requires the explicit `ghost_login` or `hidden_login` permission unless the account is the owner.
- The limiter is bounded in memory and is process-local. If the deployment is scaled to multiple application instances, replace or extend it with a shared rate-limit store before relying on a fleet-wide limit.

## Test layers

- `verify.js` is the existing broad regression suite. It includes legacy source-level assertions and integration fixtures; it remains in place until those checks can be migrated safely.
- `tests/*.test.js` contains focused Node.js tests for independently exported modules and route behavior, including chat message policy, private-call signaling/state, private-typing authorization/timers, and reconnect-safe transient cleanup.
- `scripts/chat-integration-smoke.js` exercises the running application inside CI, including authenticated HTTP and Socket.IO behavior.
- `npm test` runs the legacy regression suite and then the focused Node.js test suite.

New modules should have direct tests. Prefer assertions against exported behavior over matching implementation text. Keep a small number of source-level guards only for repository invariants that cannot yet be exercised through public behavior.

## Rules for further decomposition

1. Keep `server.js` as a composition root, not a home for new domain logic.
2. Extract one coherent domain boundary at a time; do not split files mechanically by line count.
3. Pass dependencies explicitly. Domain modules must not import `server.js` or reach into its globals.
4. Keep persistence mutations behind the existing durable-save/transaction contracts. Do not move database writes without preserving rollback, ordering, and media-cleanup guarantees.
5. Preserve every API path, Socket.IO event, payload shape, permission check, and UI behavior unless a separately reviewed change explicitly changes that contract.
6. Keep public asset names and IDs stable. Similar or byte-identical media files are not safe deletion candidates without checking catalog and persisted references.
7. Run the complete regression suite, focused tests, Docker build, and constrained HTTP/Socket.IO smoke tests after each domain extraction.

## Two delivery phases

### Phase 1 — safe foundation

- Establish an isolated maintenance branch and draft pull request.
- Add bounded login-attempt protection and asynchronous password operations.
- Extract the login routes behind an explicit module boundary.
- Add focused tests and update the validation command.
- Correct stale release-archive naming and document the new module boundaries.

### Phase 2 — application-wide modernization

- Decompose the remaining HTTP routes, Socket.IO handlers, persistence orchestration, and browser code into domain-owned modules.
- Replace fragile source-text tests with module and behavior tests while preserving the legacy regression suite until parity is demonstrated.
- Consolidate CSS and browser scripts without changing the visual or interaction contracts.
- Remove only files and assets proven unused by code, runtime references, and persisted-data compatibility checks.
- Align versioning, release automation, documentation, dependency policy, and security checks.
- Complete exact-head CI and staging validation before requesting production promotion.

## Production boundary

This branch and its draft pull request are not a deployment. No production database, persistent volume, upload directory, or hosting configuration may be changed as part of repository cleanup. Production promotion requires an independently verified volume backup, a restore drill, staging checks, and explicit approval.


## Notification HTTP boundary

- `lib/profile/notification-routes.js` owns notice sending, the authenticated notification feed, and read-all state changes.
- Eligibility, recipient lookup, profile privacy, notification persistence, and user delivery are injected from the composition root.
- The read-all route retains serialized durable persistence and restores the exact prior notification list when saving fails.
- `tests/notification-routes.test.js` covers endpoint contracts, eligibility/privacy gates, feed filtering/cache policy, and persistence rollback.


## Rank artwork, chat banners and member decoration boundary

- `lib/admin/member-decoration-routes.js` owns rank-art catalog reads/uploads/assignment/deletion, rank-level chat banner management, and per-member decoration assignment.
- The route registrar receives upload middleware, rank/owner policy, account lookup, persistence transactions, cleanup, and Socket.IO/state emitters explicitly.
- Durable-save rollback and reference-aware upload cleanup remain in the domain module; the seven-rank allowlist and separate permissions are preserved.
- Focused behavior and route-registration coverage lives in `tests/member-decoration-routes.test.js`.


## Chat tools administration boundary

- `lib/admin/chat-tools-routes.js` owns the authenticated chat-tools feed, smiley uploads, and shortcut/smiley catalogue updates.
- The module keeps the gifts-permission filter, per-section management checks, upload validation, catalogue limits, explicit empty-catalogue confirmation, durable-save rollback, and reference-aware cleanup.
- Focused route behavior coverage lives in `tests/chat-tools-routes.test.js`.


## Administrative member profile boundary

- `lib/admin/member-profile-routes.js` owns administrative profile styling, member status updates, likes/points adjustments, and avatar removal.
- Owner and higher-rank protections, exact permission gates, field validation, durable persistence rollback, Socket.IO notifications, and post-commit media cleanup remain part of the route contract.
- `tests/member-profile-routes.test.js` covers validation, authorization, persistence failures, and side-effect ordering.


## Public runtime-information HTTP boundary

- `lib/http/runtime-info-routes.js` owns the RTC configuration endpoint and the public online-member projection.
- STUN defaults, optional TURN credential gating, legacy `TURN_URL` compatibility, and the existing response shapes remain unchanged.
- The public presence endpoint exposes only its established allowlisted member fields; it does not serialize complete profile records.
- Both endpoints retain `Cache-Control: no-store`; focused behavior tests live in `tests/runtime-info-routes.test.js`.


## Authenticated chat read HTTP boundary

- `lib/http/chat-read-routes.js` owns `GET /api/history` and `GET /api/rooms`.
- `lib/profile/member-read-routes.js` owns authenticated `GET /api/state` and `GET /api/members`, including the guest-entry status transaction and canonical member-directory projection.
- The history route delegates room authorization/history shaping to the existing `roomHistoryWithAnnouncements` service and preserves the caller's account creation timestamp.
- The room-list route delegates visibility filtering to `visibleRooms`; both routes retain authentication and `Cache-Control: no-store`.
- Focused behavior tests live in `tests/chat-read-routes.test.js`.

## Asynchronous database commit contract

- `createDatabaseAsyncSaver().saveAsync()` remains the low-level generation-aware writer and returns `true` only when its snapshot is committed; it returns `false` when a newer synchronous generation supersedes that snapshot.
- `server.js` keeps that raw result behind `saveAsyncRaw()` for the private-conversation cleanup and database-restore flows that explicitly inspect the generation result and perform their own retry or rollback.
- Ordinary application writes use the `saveAsync` adapter created by `createCommittedSave()`. A superseded snapshot becomes a rejected operation, so existing transaction rollback and post-commit side-effect boundaries cannot mistake it for success.
- `tests/database-async-saver.test.js` covers committed, superseded, and rejected saver outcomes; `tests/member-decoration-routes.test.js` covers rollback and suppressed events when a save is superseded.


## Authenticated media upload boundary

`lib/chat/media-upload-routes.js` owns the HTTP upload route for private conversations and the wall. It preserves the existing upload/signature-validation middleware order, protected private-media move and directory sync, private-recipient policy, account-wide delivery, and bounded wall append service. Reopening a hidden conversation is committed through the persistence transaction before the ephemeral media message is emitted; failed commits clean up the newly moved protected file. Focused behavior and failure tests live in `tests/media-upload-routes.test.js`.


## Virtual-account administration boundary

- `lib/admin/virtual-account-policy.js` owns bounded normalization and validation for the separate virtual-account collection. It accepts only known room/rank/status values, safe same-site public image paths, unique names, and a fixed 50-account limit.
- `lib/admin/virtual-account-routes.js` owns owner/delegated-permission protected list/create/update/delete endpoints and a manual speech endpoint. Mutations use the serialized durable transaction, restore the previous collection on save failure, and emit update events only after commit. Manual speech uses the durable public-message queue, the chat word filter, a 500-character limit, and a per-account 10-second cooldown.
- `db.virtualAccounts` is independent from registered users, guests, sessions, built-in command-bot settings, and daily messages. The initial `speechMode` is fixed to `manual`; CRUD does not create logins, permissions, IP values, or chat presence.
- `tests/virtual-account-routes.test.js` covers permission boundaries, validation, bounded normalization, CRUD, and persistence rollback.

