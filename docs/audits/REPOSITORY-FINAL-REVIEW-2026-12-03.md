# Repository candidate review — 2026-12-03

## Reviewed candidate

- Repository: `ahmedalzawe80/rimaz-chat-iraqi`
- Branch: `refactor/professional-two-phase`
- Exact reviewed head: `a13a961d29b51e0f714c4e54fa219e1fdc526565`
- Pull request: [#27 — Two-phase modernization](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/pull/27)
- PR state: open, draft, unmerged; GitHub reports mergeable.
- Base branch: `main`, exact base SHA `6f15bc5282e51427a34b05c2c571b96eb663d74c`.
- Compare result: 178 commits ahead, 0 behind; 61 changed files.
- No merge, deployment, production restart, persistent-volume mutation, or old-repository deletion was performed.

## Exact-head CI evidence

[GitHub Actions run #1684](https://github.com/ahmedalzawe80/rimaz-chat-iraqi/actions/runs/47063066639) completed successfully for the exact head above.

Every step in the `validate` job passed:
- Checkout and Node.js 24 setup.
- Locked dependency installation and dependency-tree verification.
- JavaScript syntax validation.
- `npm test` (`node verify.js && node --test`).
- Production Docker image build.
- Production-container HTTP and Socket.IO smoke tests, including authenticated chat integration and concurrent request workload.
- Container memory assertions and final running-container state checks.

### Constrained-container memory result

The smoke test configured a 128 MiB memory limit (134,217,728 bytes) and required both current and peak usage to remain at or below 120 MiB (125,829,120 bytes).

Observed after the concurrent workload:
- Current cgroup memory: **87,298,048 bytes**.
- Peak cgroup memory: **114,036,736 bytes**.
- Configured hard limit: **134,217,728 bytes**.
- Container state assertion passed: not OOM-killed and still running, with the configured memory and CPU limits.

This is a successful CI workload measurement, not proof of production behavior under all traffic patterns. Hosting-provider RSS, restart, OOM, and representative-load telemetry remain external release gates.

## Source review performed

The current candidate's changed domain boundaries and their focused tests were reviewed, including:

- Persistence: asynchronous snapshot writer, generation fence, atomic replacement, last-known-good refresh, FIFO transaction queue, and rollback behavior.
- Disconnect lifecycle: session/private-conversation cleanup leases, reconnect invalidation, and private conversation retention while either participant remains online.
- Calls and room voice: private-call pair cleanup on replacement/disconnect, room membership cleanup, speaker authorization, pair expiry/capacity, and ICE/SDP validation.
- Private media: authenticated ticket issuance, account/filename binding, TTL and capacity limits, stream-time expiry and conversation-reference checks, and path confinement.
- Authentication: registration/guest/login/privileged-login route boundaries, owner bootstrap guard, permission checks, and bounded process-local login-attempt limiting.
- Admin and wall routes: explicit permission gates, transaction rollback on thrown save failures, and event/media side effects after persistence.
- Public retention: serialized transaction integration, rollback, and post-commit event/media cleanup.

The private cleanup path explicitly treats a superseded `saveAsync()` result as not committed for that cleanup operation, restores prior in-memory roots, retries persistence, and falls back to the synchronous durable saver if needed. The synchronous saver increments the generation only after atomic replacement. The async saver returns `false` when a newer synchronous generation supersedes its snapshot; this return contract must remain documented and respected when adding new call sites.

## Repository-tree inspection

The recursive Git tree at the exact reviewed head was complete (not truncated):
- 483 tree entries: 464 files and 19 directories.
- 16 tracked files at repository root.
- 19 files under `docs/`.
- 360 files under `public/`.
- No tracked symlinks.
- No tracked files larger than 5 MiB.

The project keeps synchronized browser entry files and named media assets; apparent byte-identical assets are not safe to delete without proving that catalog IDs, persisted records, or external links do not depend on their paths. No asset or runtime-data deletion was performed in this review.

## Architecture status

`server.js` remains the application composition root and is still **3,590 lines**. Several route, persistence, authentication, room, media, and signaling boundaries have been extracted and tested, but the remaining Socket.IO event handlers and browser-side code are not fully decomposed. This candidate is a staged modernization, not a complete rewrite.

The workflow does **not** run `npm audit`; this review makes no zero-vulnerability or dependency-audit claim. CI tests and an isolated Docker build also do not replace real TURN/WebRTC testing.

## Remaining release blockers

1. Create an independent, consistent backup of the live persistent volume and verify it by restoring a clone in isolation.
2. Complete staging tests for login/reconnect, public/private chat, rooms, moderation/member-card actions, uploads/private media, backup/restore, multiple devices, and WebRTC through the actual production TURN path.
3. Review hosting memory, restart, and OOM telemetry under representative load; the CI memory result is not a substitute.
4. Confirm the hosting provider's exact trusted-proxy CIDRs and that the client-IP header used by the application is sanitized/overwritten by that provider.
5. Complete the remaining full-diff review and any required dependency/security audit; obtain explicit approval before production promotion.

The connected GitHub workflow cannot inspect or back up the live hosting volume, perform an isolated production-data restore, test real TURN infrastructure, or verify provider-side telemetry and proxy configuration.

## Final disposition

- Exact-head CI run #1684: **passed**.
- Constrained 128 MiB smoke workload: **passed**, peak 114,036,736 bytes.
- Repository tree inspection at `a13a961d29b51e0f714c4e54fa219e1fdc526565`: **completed**.
- Targeted module and regression review: **completed for the areas listed above**; remaining full-diff and operational gates are still open.
- Pull request #27: **keep open and draft**.
- Production `main`: **unchanged**.
- Merge, deployment, restart, live-volume changes, and old-repository deletion: **not performed**.

This report is a source-candidate review checkpoint, not production release approval.
