# Teammate handoff: deploy the event game

Start here on the laptop used for deployment. Supabase is the database; Cloud Run hosts the app. Have access to the intended Google project and Supabase project. The release is on **GitHub main**; do not deploy the older `Vimuth-bug-fix` branch.

## 1. Get the release

```bash
git clone --branch main https://github.com/VimuthWickramasinghe/imposter_game.git
cd imposter_game
git log -1 --oneline
```

If already cloned, use a clean checkout of main and pull it. Record the commit you deploy. A local Docker installation and local Node installation are unnecessary for the source deployment below; Cloud Build uses the checked-in Node 22 Dockerfile. Install the Google Cloud CLI and sign into your authorized account on this deployment laptop.

## 2. Prepare Supabase

Open the correct project's SQL editor. For an existing project, run these **complete files in order**:

1. `supabase/migrations/202610070001_reliable_game_state.sql`
2. `supabase/migrations/202610080001_hosting_readiness.sql`

For a fresh project, run the full `supabase_schema.sql` instead. These scripts preserve stored game state when rerun. Do not delete runtime records to repair hosting.

## 3. Prepare the four secrets

In Google Secret Manager for the intended project, create:

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Your actual Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server secret/service_role key from that Supabase project |
| `ADMIN_PASSWORD` | Your private host password |
| `SESSION_SECRET` | One random signing value of at least 32 characters |

Optional: `LOGIN_URL` = your HTTPS player landing URL. Leave absent to use the public hostname visited. Set up and test the domain before printing slips. Use exact values with no trailing newline. Never use the Supabase anon/publishable key here. Keep the signing value the same throughout the event.

## 4. Deploy

Replace the project and region placeholders; do not use another project's CLI default.

macOS/Linux:

```bash
bash deploy-gcp.sh YOUR_PROJECT_ID YOUR_REGION imposter-game
```

Windows PowerShell:

```powershell
.\deploy-gcp.ps1 -ProjectId YOUR_PROJECT_ID -Region YOUR_REGION -ServiceName imposter-game
```

The scripts preserve existing secrets, build the Dockerfile, correct old container/env overrides, pin secret versions and check the running service. If an IAM/setup step fails, **stop and fix the reported error** using [GCP_DEPLOY_GUIDE.md](GCP_DEPLOY_GUIDE.md). The build account needs `roles/run.builder`; the runtime account needs access to the secrets. The deployer needs the documented source-deployment and service-account permissions. Scripts do not grant these roles themselves.

If you add a secret version, rerun deployment to create a revision using it. Do not rotate the signing secret during play.

## 5. Confirm the release is usable

Use the printed Cloud Run URL or configured domain:

- `/api/health`: HTTP 200, `status: ready`, `storage: supabase`, empty issues.
- `/admin`: log in with `admin` and your ADMIN_PASSWORD; configure tables and every round.
- `/display`: open on projector and scan its QR using actual phones.
- Player landing page: join two or more tables, save clues in three collections, vote, reveal, advance and finish a practice game.
- Reload and briefly disconnect a phone; the same active table must recover. Retry a failed clue save while keeping that page open.
- Reset **only the practice game before admission**, then have participants join the new game. Codes and plans remain.

Complete [EVENT_RUNBOOK.md](EVENT_RUNBOOK.md) on the venue network before starting with 100 students. The code is tested with 100 simulated participants across two app instances; physical Wi-Fi and the actual cloud environment still need this rehearsal.

For failures, follow [HOSTING_TROUBLESHOOTING.md](HOSTING_TROUBLESHOOTING.md). A web page loading alone does not prove database writes or sessions work. Record the last rehearsed compatible Cloud Run revision for rollback; preserve the database and signing secret.
