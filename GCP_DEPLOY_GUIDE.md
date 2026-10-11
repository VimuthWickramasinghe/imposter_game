# Hosting on Google Cloud Run

Use this guide for the checked-in Docker application. Supabase PostgreSQL holds the live game, players, clues, votes, timers and retry receipts. Cloud Run instances share the same database and signing secret. A bucket is optional for a printable QR; it is not the game database.

## 1. Confirm the target before deploying

Deploy the updated **main** branch or a recorded release commit. The repository also has an older `Vimuth-bug-fix` branch with the previous browser state implementation; do not use it for this release. Check your local branch and commit before uploading:

```bash
git branch --show-current
git log -1 --oneline
```

Record the **project ID**, **region**, **service name**, and public player domain. Use the actual project ID, not its display name. Check billing is enabled. Every command below explicitly selects the project; do not rely on another project's active CLI setting.

```bash
gcloud auth login
gcloud projects describe YOUR_PROJECT_ID --format='value(projectId,projectNumber)'
gcloud run services list --project=YOUR_PROJECT_ID --region=YOUR_REGION
```

For a new service, `imposter-game` is the suggested name. Choose a region near the event and database. Use one public hostname consistently on the host laptop, projector and phones; cookies are scoped to their hostname.

## 2. Apply the Supabase schema

In the intended Supabase project's SQL editor:

- **New database:** execute the entire `supabase_schema.sql` once.
- **Existing database:** execute `supabase/migrations/202610070001_reliable_game_state.sql`, then `supabase/migrations/202610080001_hosting_readiness.sql`.

Both migrations can be rerun and preserve the saved game. Do not delete `game_runtime` or `game_runtime_commands` to fix deployment errors. The second migration adds a read-only readiness function and refreshes the API schema cache.

Legacy table codes and round plans import only when no live runtime state exists. Invalid legacy setup produces an error rather than silently discarding data. Correct the legacy rows before first initialization: 2–20 unique teams, unique four-letter codes, and 1–10 complete round plans.

Upgrade between games. An old browser-only round cannot be migrated. Reload old tabs and have players rejoin once after the coordinated upgrade.

## 3. Create server configuration

Create these named secrets in **the same Cloud project** using Secret Manager's console. Paste exact values without quotation marks or trailing newlines.

| Secret name | Value |
| --- | --- |
| `SUPABASE_URL` | Actual Supabase project URL, for example `https://PROJECT_REF.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | That project's server `service_role` key or server secret key; never its anon/publishable key |
| `ADMIN_PASSWORD` | Host password |
| `SESSION_SECRET` | Shared random value, at least 32 characters |
| `LOGIN_URL` (optional) | Public player landing URL (`https://imposters.keyblocks.org` in production); not `/admin` |

Generate `SESSION_SECRET` locally with `openssl rand -hex 32` and store it privately. Keep its value unchanged throughout the event, across all instances and serving revisions. `ADMIN_USERNAME` defaults to `admin`; an existing server override is retained by the deployment scripts.

The scripts preserve existing secrets and pin **numeric enabled versions** for each deployed revision. Adding a new secret version requires deploying a new revision; existing processes retain their environment values. Never disable a version still referenced by a serving revision. Google recommends pinning environment secrets to a specific version. See [Cloud Run secrets](https://docs.cloud.google.com/run/docs/configuring/services/secrets).

Without `LOGIN_URL`, the QR and slips use the public request hostname. Finish domain/DNS/TLS setup and verify the QR from a phone before printing. Credentials must never use `NEXT_PUBLIC_` names. Do not set `GAME_STORAGE=file` on Cloud Run.

## 4. Prepare the build and runtime identities

These are separate responsibilities even if the same account currently handles both. The deployment scripts show the selected identities and stop when preflight fails. They never grant IAM automatically.

The build account needs the supported `roles/run.builder` role on the project. The deployer needs source deployment permissions and permission to act as the runtime service account and selected compute/custom build service account. API enablement, secret creation, and publishing a public service also need the appropriate administrative permissions. Have the project administrator follow Google's [source deployment permission guide](https://docs.cloud.google.com/run/docs/deploying-source-code).

For a known build account, an administrator can grant:

```bash
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member=serviceAccount:BUILD_ACCOUNT_EMAIL --role=roles/run.builder
```

For the selected build account and runtime account, an administrator can grant the deployer permission to act as that identity (repeat if different):

```bash
gcloud iam service-accounts add-iam-policy-binding ACCOUNT_EMAIL \
  --project=YOUR_PROJECT_ID --member=user:DEPLOYER_EMAIL \
  --role=roles/iam.serviceAccountUser
```

See [Cloud Build account permissions](https://docs.cloud.google.com/build/docs/cloud-build-service-account-updates) for custom/default build identities.

Grant the **runtime** account secret access on each configured secret (repeat with its name):

```bash
gcloud secrets add-iam-policy-binding SECRET_NAME --project=YOUR_PROJECT_ID \
  --member=serviceAccount:RUNTIME_ACCOUNT_EMAIL \
  --role=roles/secretmanager.secretAccessor
```

Wait a few minutes for IAM changes to propagate. Broad project storage administrator access is unnecessary for game runtime.

## 5. Deploy the checked-in source

From this repository on macOS/Linux:

```bash
bash deploy-gcp.sh YOUR_PROJECT_ID YOUR_REGION imposter-game
```

Optional fourth/fifth arguments select runtime/build service account emails:

```bash
bash deploy-gcp.sh YOUR_PROJECT_ID YOUR_REGION imposter-game \
  RUNTIME_ACCOUNT_EMAIL BUILD_ACCOUNT_EMAIL
```

On Windows PowerShell:

```powershell
.\deploy-gcp.ps1 -ProjectId YOUR_PROJECT_ID -Region YOUR_REGION -ServiceName imposter-game
```

Optional switches are `-RuntimeServiceAccount`, `-BuildServiceAccount`, and `-SkipPrompts`. `-SkipPrompts` requires existing secrets or explicit values in local `.env`/`.env.local`. On Bash, a noninteractive deployment requires the four secrets to exist already. Neither script supplies placeholder passwords or an unrelated domain.

The scripts build the Dockerfile in Cloud Build, select the runtime identity, mount pinned secrets, remove conflicting old literal variables, clear previous buildpack and command/argument overrides, set port 8080, and deploy 2 vCPU / 2 GiB with concurrency 100, one warm instance, at most five instances, and a 60-second timeout. They stop on failed commands and verify `/api/health` and `/api/game` before reporting success. A failed verification can leave the new revision serving; follow the troubleshooting guide immediately.

The `.gcloudignore` and `.dockerignore` exclude credentials, local game state and generated files. Fonts are checked into the application; building needs npm and container registries, but no Google Fonts access. The runtime starts Node 22's standalone server, listens on `0.0.0.0:$PORT`, and serves copied static assets. See Google's [container contract](https://docs.cloud.google.com/run/docs/container-contract).

## 6. Verify before admitting students

Open `https://YOUR_PUBLIC_HOST/api/health`. Require HTTP **200**, `status: ready`, `storage: supabase`, and no issues. A successful page load alone is insufficient. Then follow [EVENT_RUNBOOK.md](EVENT_RUNBOOK.md) for a complete practice game on real phones and the event Wi-Fi.

Use [HOSTING_TROUBLESHOOTING.md](HOSTING_TROUBLESHOOTING.md) for build, startup, permission and database errors. The local checks simulate 100 participants; production latency and Wi-Fi still need rehearsal.

## Optional Cloud Storage QR copy

At `/display`, enlarge the QR and download `imposter-game-qr.svg`. Upload it to your existing bucket:

```bash
gcloud storage cp imposter-game-qr.svg gs://YOUR_BUCKET/imposter-game-qr.svg \
  --project=YOUR_PROJECT_ID --content-type=image/svg+xml
```

Use the bucket's intended access settings. The live projector continues generating its QR inside the app. After changing the player URL, export a new QR and replace printed copies. See the [Cloud Storage copy reference](https://docs.cloud.google.com/sdk/gcloud/reference/storage/cp).
