# Virtual-account manager design — Phone Host reference

Date: 2026-12-06

## Evidence from the supplied recording

The reference screen labelled «الوهمي الناطق» is a virtual-account manager, not the existing command-bot settings screen. The visible form fields are:

- Account/display name
- Status
- Image
- Room
- Rank / rank color
- Country

The visible table includes image, name, rank, country, room, and an IP column. The recording establishes the field labels and management intent, but it does not establish a safe or complete definition for IP handling, automatic speech cadence, or whether the accounts should be counted as ordinary human members.

## Current Rimaz implementation findings

- Existing `db.botSettings` and `/api/admin/bots` manage built-in command features (welcome, anti-spam, games, statistics, admin commands).
- Existing `createBuiltInBotCommandHandler` processes commands typed by a real connected user. It is not a virtual-account identity/runtime.
- Existing daily messages are a separate scheduler and must not be conflated with virtual identities.
- No virtual-account collection, CRUD API, or virtual-account runtime was found in the reviewed branch.
- Reusing `users`, `guests`, login sessions, or member IP records for virtual identities would blur trust boundaries and could distort member counts, moderation, permissions, and privacy.

## Approved engineering direction

Build this as a separate first-class feature, isolated from registered users, guests, command bots, and scheduled announcements.

### Data model

Persist a bounded `db.virtualAccounts` array. Each record should have:

- Stable generated `id` (not a login name or session identifier)
- `name` (validated and unique among virtual accounts, and never allowed to collide with a registered member or guest)
- `enabled` boolean
- `status` short public status text
- `imageUrl` referencing an approved public image asset
- `roomId` referencing an existing eligible room
- `rankId` referencing an allowed display rank; do not grant real permissions
- `rankColor` validated against the existing color policy
- `country` short display label
- `speechMode` with safe default `manual`
- Optional bounded message templates and schedule settings only after the runtime policy is implemented and tested
- `createdAt` and `updatedAt`

Do not persist or display a fabricated IP address. Do not attach a virtual account to `users`, `guests`, `sessions`, account permissions, login history, or member-number allocation.

### Runtime and transparency

- Virtual accounts must be visibly labelled as automated / «حساب آلي» in every member list and message presentation.
- They must not count as human registered members, guests, or genuine online users in statistics.
- Default behavior is manual posting from the admin panel. Scheduled speech is a separate opt-in mode with bounded templates, minimum interval, per-room rate limits, duplicate suppression, and a global emergency disable.
- No private messages, direct user targeting, impersonation of real accounts, or use of a human account's avatar/name.
- Every automated message must carry explicit server-generated provenance (virtual account ID and automated marker); clients must not be able to submit that marker through normal member message endpoints.
- Virtual accounts receive no login credentials, sessions, moderation exemptions, or rank permissions.

### Authorization and persistence

- Add a dedicated `virtual_accounts_manage` capability; do not reuse `bots_manage` or `permission_manage`.
- Owner and explicitly delegated ranks only.
- Validate all fields on the server; enforce unique IDs/names, room existence, image path policy, text length limits, maximum record count, and color allowlist.
- Create/update/delete through the existing serialized persistence transaction and rollback pattern.
- Audit create/update/enable/disable/delete and manual/scheduled speech actions without logging private message content or secrets.
- Deleting an account must first stop its scheduled task and remove only assets proven unreferenced elsewhere.

## Implementation sequence

1. Add pure normalization/validation helpers and unit tests for malformed records, duplicate names, invalid rooms, untrusted URLs, overlong fields, and count limits.
2. Add owner/rank permission catalogue and dedicated CRUD routes with transaction rollback tests.
3. Add a separate admin UI screen matching the recorded fields and table; do not rename the existing «إدارة البوتات» tab.
4. Add transparent presence rendering and bot-provenance message rendering, with tests that virtual accounts never inflate human counts or enter account/session collections.
5. Add manual speech first. Add scheduled speech only after rate-limit, duplicate suppression, restart/recovery, and emergency-disable tests pass.
6. Run full CI and visual checks on phone and desktop before merge or release.

## Explicitly deferred

- Showing an IP column: the video shows a column but does not define its meaning or lawful source. Never invent or expose a fake IP.
- Unrestricted autonomous chatter: the recording does not specify cadence, source content, or safety controls.
- Private messaging, human impersonation, login/session creation, and counting bots as real members.
- Automatic deletion of inactive human accounts and global private-file purges; these have separate retention and ownership risks documented in the audit.
