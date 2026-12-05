# Rimaz Chat

Rimaz is a Node.js chat application using Express and Socket.IO. The repository contains the server, synchronized browser entry files, public media assets, and regression checks.

## Requirements

- Node.js 24 LTS (the repository pins the major version in .nvmrc)
- npm

## Run locally

```sh
npm ci
npm start
```

Use `npm ci` for a clean, repeatable install from the committed `package-lock.json`. When intentionally changing dependencies, update `package.json` and `package-lock.json` together with `npm install`, review the diff, and validate with `npm ci`.

The server listens on port `3000` by default. Set `PORT` to override it.

## Validate changes

```sh
npm ci
node --check server.js
node --check verify.js
npm test
docker build -t rimaz-chat-iraqi:local .
```

The regression suite is run by GitHub Actions for pull requests that change application code, assets, build configuration, or repository maintenance files. Passing local checks is not a substitute for a staging smoke test.

## Persistent runtime data

Set `DATA_DIR` to a persistent writable directory. The application stores its database, uploaded files, and private media under this directory:

- `data.json`
- `uploads/`
- `private-media/`

If `/data` exists and `DATA_DIR` is not explicitly set, the server defaults to `/data/rimaz`. Otherwise it defaults to the repository's `data/` directory. For hosted deployments, mount a persistent volume at `/data` and set `DATA_DIR=/data/rimaz`.

**Important:** the small root-level `data.json` tracked in Git is an initial placeholder with a warning, not the live database. Never copy it over the persistent database. Keep the hosting volume and its contents when rebuilding or deploying the application.

### Private conversation retention and backup scope

One-to-one private conversations are intentionally transient. Their messages are held in runtime memory rather than committed to the durable database. When both participants are offline, the conversation and its associated private media are removed after the five-minute disconnect grace period. Any remaining private history and files are also purged at server startup. Do not promise users that private conversations or private-media files survive a restart.

The JSON database backup and the full archive do not contain private messages or the `private-media/` directory. The full archive includes the durable database snapshot and the referenced public uploads; it is not a copy of transient private conversations. Restoring a database also clears active sessions and private messages. The restore preview endpoint accepts a JSON database backup; it does not unpack the `.tar.gz` full archive or restore its `uploads/` files automatically. A full-archive recovery therefore needs a rehearsed maintenance/offline procedure that extracts the archive and restores both the public uploads and database snapshot to the persistent volume. Do not upload the `.tar.gz` file to the JSON restore form. Before treating a backup as production recovery, verify the complete procedure on an isolated environment with the same persistent-volume layout and separately account for any data that the application intentionally treats as temporary.

## Public configuration

- `PORT`: HTTP port; defaults to `3000`.
- `DATA_DIR`: persistent runtime data directory.
- `PUBLIC_SITE_URL`: canonical public origin used for SEO metadata, robots.txt, and sitemap.xml.
- `TRUSTED_PROXY_CIDRS`: optional comma-separated IP/CIDR ranges for the hosting reverse proxies only.
- `TRUSTED_PROXY_HEADER`: exactly one provider-sanitized header: `cf-connecting-ip`, `x-real-ip`, or `x-forwarded-for`. Forwarded client-IP values are ignored unless both this header and the immediate proxy's documented CIDR range are configured. The default is to trust no forwarding header. Configure both values only from the hosting provider's documentation; never trust all public IPs or guess a range. The admin health endpoint reports whether both trust-boundary settings are active.

The admin health panel reports process RSS/heap plus cgroup memory current/peak/limit, OOM counters, and CPU throttling when the host exposes cgroup v2 metrics. These live counters do not replace provider restart history.

### First-time owner setup

Configure these values in the hosting provider's private environment-variable settings; never commit secrets to Git or paste them into issue reports:

- `OWNER_NAME`: optional canonical owner account name. Keep it consistent when restoring the database on another deployment.
- `OWNER_BOOTSTRAP_PASSWORD`: a high-entropy, one-time owner-registration token of at least 24 characters. Use it only for the first owner registration, then remove it from the hosting environment after the owner account is created.
- `RIMAZ_ALLOW_EMPTY_DATABASE_INIT`: set to `true` only for the intentional first start with a new, empty persistent volume. Remove it after the initial database is created. Do not enable it when migrating or recovering an existing site; the server deliberately refuses to silently initialize an empty database on an existing persistent mount.

For a hosted deployment, set `DATA_DIR=/data/rimaz` only after confirming the provider has mounted a persistent writable volume at `/data`. Configure trusted-proxy variables only from the provider's documented proxy CIDRs and sanitized client-IP header; otherwise leave them unset.

## Repository layout

- `server.js`: Express, Socket.IO, API routes, persistence, and runtime cleanup.
- `index.html`: primary browser entry file used for server-rendered SEO metadata.
- `public/index.html`: synchronized fallback copy; keep it byte-identical to the root entry file.
- `public/gifts/`, `public/smileys/`, `public/vip-gifts/`: built-in media served from disk.
- `verify.js`: regression checks.
- `lib/`: isolated persistence, backup, trusted client-IP, health, and authentication modules. Account entry and login handlers are registered through dependency injection; the failed-login limiter is independently testable.
- `tests/`: focused Node.js unit and route-behavior tests; the legacy full regression suite remains in `verify.js` during decomposition.
- `scripts/chat-integration-smoke.js`: CI-only authenticated integration checks against the running container (public/private chat, private-media authorization/playback, voice and call signaling).
- `.github/workflows/`: pull-request validation and controlled release-archive artifact generation.
- `.github/dependabot.yml`: scheduled dependency update proposals for GitHub Actions and npm.
- `package-lock.json`: exact npm dependency tree used by local, CI, and Docker clean installs.
- Release archive: generated on demand by GitHub Actions after source validation, tested from its extracted contents, and uploaded as a 30-day workflow artifact. It is not stored in the repository or committed to Git.

## Deplexo deployment

The repository includes `deplexo.yaml` to select the root Dockerfile and pin this web app to port `3000`. The server binds to `0.0.0.0` and reads the runtime `PORT` value. Deplexo mounts the app's persistent data volume at `/data` by default; keep `DATA_DIR=/data/rimaz` so the database and uploads stay on that volume. Deplexo's container filesystem is read-only outside supported writable mounts, so do not move runtime writes beside the application source.

Deplexo gives each app a named data volume mounted at `/data` by default. The volume belongs to the worker and is not shared across separate apps or regions; it is deleted when the app is deleted. Keep an independent backup outside Deplexo and test recovery before any app deletion or migration. If automatic deployment is enabled, pushes to the branch configured in the dashboard can replace the running container. Keep production pointed at `main` while PR #27 remains a draft, and verify the configured branch and deployment history before merging. GitHub Actions also smoke-tests the production image with a read-only root filesystem, a temporary `/tmp` mount, and a persistent `/data` mount. This catches writes to unsupported paths, but it does not prove the ownership or permissions of the actual Deplexo volume. The current Dockerfile still runs as the base image's default root user; Deplexo recommends an unprivileged runtime user. Do not switch to `USER node` blindly because an existing `/data` volume may have root ownership. Verify or safely migrate the actual volume ownership first, then run the read-only smoke test as the unprivileged image user before production.

Official references: [Docker builds](https://docs.deplexo.com/guides/docker/), [storage and filesystem](https://docs.deplexo.com/operations/storage/), [environment variables](https://docs.deplexo.com/guides/environment/), and [configuration reference](https://docs.deplexo.com/reference/configuration/).

## Docker

The Dockerfile installs production dependencies with `npm ci --omit=dev` from the committed lockfile and copies the application. `.dockerignore` excludes runtime data, local dependencies, archives, and repository-only workflow files from the image build context. The persistent data volume must be mounted separately; it is not part of the image.

## Safe repository workflow

Work on a feature or maintenance branch and open a pull request to the repository's designated integration branch. The current modernization candidate is isolated on `refactor/professional-two-phase` as draft PR #27, which currently targets `main`; `main` remains unchanged until the candidate passes the required review and release gates. Promote to production only after exact-head CI, a verified persistent-volume backup and restore drill, staging smoke tests, and explicit approval.

Application changes are integrated through reviewed pull requests. On an explicit `workflow_dispatch`, `Validate Rimaz Project` first validates the source, then builds the release ZIP in runner temporary storage, checks safe paths and exact tracked-file parity, extracts and tests it, builds its Docker image, and uploads it as a 30-day workflow artifact. Ordinary pushes do not generate or commit ZIP files. The artifact workflow is read-only: it does not update `main`, merge branches, deploy to Deplexo, or change live data. You do not need to edit or upload the ZIP manually.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the required branch, validation, and review process.

## Documentation index

See [docs/README.md](docs/README.md) for the categorized index of project records, audits, and operations notes. The root [CHANGELOG.md](CHANGELOG.md) records application and repository changes.
