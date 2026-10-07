# Google Cloud Run deployment

The application serves Next.js pages and authenticated game commands from Cloud Run. Supabase stores the shared game state and durable command receipts. Player identity uses signed HttpOnly cookies, so instances can restart or change without relying on sticky sessions.

## Database upgrade

Apply `supabase/migrations/202610070001_reliable_game_state.sql` in the Supabase SQL editor before deploying this revision. For a fresh Supabase project, use `supabase_schema.sql`.

The migration adds `game_runtime`, `game_runtime_commands`, and transaction functions that guard against stale writes and duplicate commands. It restricts those tables and functions to `service_role`, and removes browser access to the legacy setup tables. It preserves existing team and round configuration for the server to import on first startup. Rerunning the migration does not clear saved state.

Deploy between games. State held only in an old host browser, including an unfinished round, is not migrated. All host and participant tabs must load the new version and participants must rejoin after the upgrade.

## Server secrets

Create these secrets in Google Secret Manager and mount them as runtime environment variables:

| Secret / environment variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Existing Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service role key from that project |
| `ADMIN_PASSWORD` | Host login password |
| `SESSION_SECRET` | Random signing secret, at least 32 characters |
| `LOGIN_URL` | Optional public game URL used on slips and the stage QR code |

Generate a signing secret locally with `openssl rand -hex 32`. Use the same value on all instances and revisions serving the event. Changing it signs out existing sessions. `ADMIN_USERNAME` defaults to `admin`; configure it separately if desired.

The publishable/anon key is insufficient for the new private state tables. Never name the service role key, host password or signing secret with a `NEXT_PUBLIC_` prefix. The Docker image uses Node 22 and contains no baked-in project credentials.

## Deployment scripts

Both scripts use the same Cloud Run resource settings and the same runtime secrets:

```bash
bash deploy-gcp.sh YOUR_PROJECT_ID us-central1 imposter-game
```

```powershell
.\deploy-gcp.ps1 -ProjectId YOUR_PROJECT_ID -Region us-central1 -ServiceName imposter-game
```

The Bash script prompts for missing secrets and can update existing ones. The PowerShell script reads `.env` and `.env.local` for defaults, creates missing secrets, and prompts when values are absent. `-SkipPrompts` requires missing secrets to have supplied defaults. Neither script creates placeholder credentials. Existing secrets are preserved unless explicitly updated.

Defaults are 2 vCPU, 2 GiB RAM, one warm instance, at most five instances, request concurrency 100, and a 60-second request timeout. These are deployment settings, not a guarantee of a particular user capacity. The application supports multiple instances through the shared database and signing secret; session affinity is unnecessary.

## Manual deployment

Authenticate `gcloud`, select the project, enable Cloud Run / Secret Manager / Cloud Build APIs, and give the runtime service account `roles/secretmanager.secretAccessor` for the required secrets. Then deploy:

```bash
gcloud run deploy imposter-game \
  --source . \
  --region us-central1 \
  --platform managed \
  --allow-unauthenticated \
  --cpu=2 \
  --memory=2Gi \
  --concurrency=100 \
  --min-instances=1 \
  --max-instances=5 \
  --timeout=60s \
  --set-secrets="SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,ADMIN_PASSWORD=ADMIN_PASSWORD:latest,SESSION_SECRET=SESSION_SECRET:latest,LOGIN_URL=LOGIN_URL:latest"
```

Omit the `LOGIN_URL` mount if that optional secret is not configured; the runtime config endpoint uses the public request address instead. `GAME_STORAGE=file` is for a single local production smoke test only and is rejected on Cloud Run.

## Verify the deployed event environment

Sign in at `/admin`, verify the imported codes and planned rounds, and download new slips from the actual public address. Join from separate phones, start a practice round, submit clues and votes, and confirm the stage display receives updates. Briefly disable a phone's network and restore it; the player should return to the same table and latest round. Reset the practice game before the event, preserving the printed codes and round plans.

Local load results are recorded in `REVIEW.md`. Actual Cloud Run, Supabase latency, event Wi-Fi, and Safari / Android devices still require a rehearsal on the deployed service.

## Custom domain and optional Cloud Storage QR export

Set `LOGIN_URL` to the public player landing URL before printing slips. With no override, `/api/config` derives the public HTTPS host from the Cloud Run request. The QR, on-screen address and slips all use that URL. Generated QR SVGs are served by `/api/qr` within the application, and changing the target URL generates a new image.

For a permanent Cloud Storage copy, open `/display`, enlarge the QR, and download **imposter-game-qr.svg**. Upload that file to your existing bucket:

```bash
gcloud storage cp imposter-game-qr.svg gs://YOUR_BUCKET/imposter-game-qr.svg \
  --content-type=image/svg+xml
```

The [official Cloud Storage copy command](https://docs.cloud.google.com/sdk/gcloud/reference/storage/cp) supports local file uploads and explicit content types. This export uses the bucket's existing access settings. When the game domain changes, download and upload the updated image. The live display continues generating its QR from current runtime configuration.
