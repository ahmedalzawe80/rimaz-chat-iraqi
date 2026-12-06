# Deplexo chat-restart control — 2026-12-06

## Finding

The repository's deployment configuration and operations documentation identify **Deplexo** as the hosting provider. The app is a Docker-based web service, uses port 3000, and stores durable runtime data under `DATA_DIR=/data/rimaz` on the provider's persistent `/data` volume.

The requested legacy-admin action “إعادة تشغيل الدردشة” means replacing/restarting the hosted application container, not refreshing a browser page, restarting the wall feature, disconnecting one member, or clearing chat data.

## Provider behavior verified from official documentation

- Deplexo distinguishes a **process-only restart** (replace the container using its existing image and current runtime configuration) from a **redeployment** (build the selected source revision, then replace the container).
- Deplexo's published User API endpoint `POST /user/api/v1/apps/{id}/restart` is a **redeployment** endpoint, not a process-only restart. For Git apps, an empty JSON body selects the latest source. It requires the `app:restart` scope; selecting a specific commit or replacement source additionally requires `app:deploy`.
- The API's `start` and `stop` actions are separate lifecycle controls. They must not be chained to imitate a restart.
- A queued/accepted deployment is not proof that the app is running. The provider's deployment state/logs and the live app must be checked after the operation.
- Container replacement briefly interrupts service. The app must handle termination signals and clients must reconnect.

Official references:
- [Deplexo deployment lifecycle](https://docs.deplexo.com/operations/deployments/)
- [Deplexo User API — restart/redeploy endpoint and scopes](https://docs.deplexo.com/reference/user-api/)
- [Deplexo CLI reference — app lifecycle commands](https://docs.deplexo.com/reference/cli/)
- [Deplexo MCP guide — start/stop semantics and do not chain stop/start](https://docs.deplexo.com/guides/mcp/)
- [Rimaz README — Deplexo deployment and persistent runtime data](../../README.md)

## Impact on Rimaz

- Existing connected users will lose their live sockets during container replacement and need to reconnect.
- The durable database and public uploads are intended to survive because they live on the mounted persistent volume at `/data/rimaz`; replacing the image is not itself a database deletion.
- One-to-one private conversations are transient in-memory state. Rimaz clears private history and private media at startup, so they do **not** survive a full app restart.
- A provider restart/redeploy is production-impacting and must not be triggered during repository validation or CI.

## Implementation decision

**Do not implement the in-app “restart chat” button by calling Deplexo's public `/apps/{id}/restart` endpoint and label it a process-only restart.** That endpoint can redeploy the latest Git source, which is materially different from a container restart using the already-built image and could deploy source beyond the currently reviewed production revision.

The public docs establish the process-only restart behavior as a provider capability, but do not establish a supported process-only restart API endpoint. Until Deplexo documents or confirms a safe dashboard/API action for that exact operation, keep this control out of the app rather than substituting redeployment or stop/start.

If the owner later explicitly chooses a **redeploy** control instead, it must be named accurately (“إعادة نشر التطبيق”), be owner-only, require an explicit confirmation that warns about temporary disconnection and loss of transient private conversations, use a server-side secret with only the required provider scope, never expose credentials to the browser/logs, and verify the returned deployment to a healthy running state. An accepted request alone must never be reported as completion.

## Current safety boundary

No Deplexo API key, app UUID, or provider-side process-only restart capability has been verified in this task. No provider request was sent. No app was stopped, restarted, redeployed, merged, or deployed. No production data or persistent volume was changed.
