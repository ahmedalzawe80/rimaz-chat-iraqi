# Media integrity and memory diagnostics — 2026-11-30

## Status

Read-only diagnostics candidate on branch `review/media-integrity-and-memory-diagnostics-2026-11-30`, based on production-source commit `b305cb9a4ca700b9e1a5e9453a2df245256e3c9b`.

This work does not modify Deplexo, the persistent volume, the database, or uploaded files. It is not merged or deployed.

## Media-reference audit

- Adds an owner/site-admin/health-view protected diagnostic endpoint: `GET /api/admin/media-integrity`.
- Scans only structured public-upload references already present in the in-memory database and uses `lstat` on each referenced path.
- Separates healthy, missing, non-regular/symlink, and unreadable files.
- Reports a bounded number of results and structural reference locations. Dynamic member-map keys and file contents are never returned.
- Performs no writes, deletions, placeholder creation, or database cleanup.
- This identifies where a missing file is referenced; it does not recover the file or establish why it disappeared.

## Memory trend

- Captures process RSS, V8 heap, external memory, ArrayBuffers, cgroup current/peak memory, and OOM counters every 30 seconds.
- Keeps at most 120 samples in process memory and exposes the most recent 60 through the existing owner/admin health endpoint.
- The health page displays the last 12 samples and the RSS change across the returned history.
- Samples are volatile and reset on process restart. The sampler is bounded and does not write to the database.
- A rising trend is evidence to investigate, not by itself proof of a leak. A flat trend does not rule out short peaks between samples.

## Next evidence

1. Run the new read-only diagnostics on the deployed copy only after the candidate is separately approved for staging/deployment.
2. Compare memory trend samples with Deplexo's cgroup peak/OOM counters and provider lifecycle events under representative traffic.
3. Obtain an independent provider-supported full-volume backup and perform an isolated restore before any production data repair.
4. Recover a missing upload only from a verified independent copy. Do not delete its database reference or create a placeholder.

## Release boundary

No merge, deployment, restart, rebuild, volume access, database mutation, or media deletion is authorized by this candidate.
