# Hosting troubleshooting

First identify the failed stage: **source build**, **container startup**, or **running app/API**. Record the exact error, project ID, region and revision. Use [GCP_DEPLOY_GUIDE.md](GCP_DEPLOY_GUIDE.md) for the complete setup sequence.

## Read the right logs

Replace all placeholders with the intended game project. These commands read logs and metadata, not Secret Manager values.

```bash
gcloud builds list --project=YOUR_PROJECT_ID --region=YOUR_REGION --limit=5
gcloud builds log BUILD_ID --project=YOUR_PROJECT_ID --region=YOUR_REGION
gcloud run services describe imposter-game --project=YOUR_PROJECT_ID \
  --region=YOUR_REGION --format='value(status.url,status.latestReadyRevisionName)'
gcloud run services logs read imposter-game --project=YOUR_PROJECT_ID \
  --region=YOUR_REGION --limit=80
```

A build may be in the global location; use `--region=global` when its metadata specifies global. Keep credentials and private game state out of pasted logs. Google provides a [Cloud Run troubleshooting guide](https://docs.cloud.google.com/run/docs/troubleshooting).

## Source build or deployment fails

| Error or symptom | Fix |
| --- | --- |
| Build account lacks permission, Artifact Registry/source upload denied | Confirm the selected build account, enabled APIs and `roles/run.builder`. Check deployer permissions. The script prints the required account; do not grant a role to a different account. |
| Runtime secret access denied | Grant `roles/secretmanager.secretAccessor` on the named secrets to the selected runtime account. Confirm the pinned versions are enabled. |
| Cannot update environment variable because its type is different | Use the updated scripts. They remove old literal values before mounting secrets in the same revision. Manual deployment must also remove the conflicting literals. |
| Dockerfile ignored / buildpack base-image conflict | Run the checked-in script; it resolves the repository source directory and clears the old base image. Ensure Dockerfile is included in the source upload. |
| `npm ci` lockfile error | Use the checked-in `package-lock.json` with Node 22. Do not omit optional dependencies or reuse a macOS `node_modules` directory in Cloud Build. |
| Build fails downloading fonts | Current code uses local fonts. Confirm Cloud Build received the latest revision and `src/app/fonts/*.woff2`. |
| Organization policy rejects public access | An administrator must permit public invocation for this event service or provide an approved public access path. Students need to reach the player portal. |

The scripts stop at failed setup/build/verification. Do not treat an earlier success message from an old script as proof the current revision is working.

## Container fails to start

Use the checked-in Dockerfile and standalone build. The updated scripts reset old command/argument overrides with `--command= --args=` and set `--port=8080`, so an older service cannot keep a conflicting start command. The process must listen on `0.0.0.0` and Cloud Run's supplied `PORT`; the image defaults to 8080. A locally built image must support Linux AMD64. Do not deploy a Mac ARM image without the required platform. Startup does not require browser credentials or a connection to Supabase to bind the port.

Missing server configuration produces an actionable HTTP 503 from `/api/health`; it is separate from a process that never starts. A missing Docker daemon locally does not block `gcloud run deploy --source`, which builds remotely.

## `/api/health` returns 503

Read the JSON `issues[].code`. It contains correction instructions without credentials. This endpoint is read-only and never resets or seeds a game.

| Issue code | Correction |
| --- | --- |
| `SUPABASE_URL_MISSING` / `SUPABASE_URL_INVALID` | Set the actual project URL; remove placeholder text. |
| `SUPABASE_SERVER_KEY_MISSING` / `SUPABASE_SERVER_KEY_INVALID` | Mount that project's server secret or `service_role` key, not its public key. |
| `ADMIN_PASSWORD_MISSING` / `ADMIN_PASSWORD_NEWLINE` | Set a nonblank password with no newline. |
| `SESSION_SECRET_INVALID` | Supply one shared random value of at least 32 characters, with no newline. Deploy it consistently between games. |
| `FILE_STORAGE_ON_CLOUD_RUN` | Remove file mode and configure Supabase. Container files are not shared durable storage. |
| `DATABASE_MIGRATION_REQUIRED` | Apply both migrations in order, or the full fresh schema. Refresh the Supabase API schema cache. |
| `DATABASE_SCHEMA_NOT_READY` | Reapply both migrations to restore tables, runtime record, RPCs and permissions. Do not delete the saved state or receipts. |
| `DATABASE_ACCESS_DENIED` | Check that the key belongs to this project and has server privileges; check `service_role` grants. |
| `DATABASE_UNAVAILABLE` | Check Supabase status/project availability, credentials and outbound network access. If all egress uses a VPC, confirm an internet route/NAT to Supabase. |

After correcting Secret Manager values, **deploy a new revision**. Existing instances do not reload environment secrets. Recheck readiness and the public game API, then rehearse.

## Players reconnect repeatedly

Keep all phones, projector and host on one public hostname. Confirm all serving revisions use the same database and signing secret. Inspect API 503 responses, Cloud Run errors and Wi-Fi/captive portal behavior. The app retains the last view during outages and retries acknowledged actions safely; connectivity still has to return.

Do not reset a running game, clear database records, rotate the signing secret, or repeatedly ask players to clear browser storage as a connectivity fix. If a phone lost its cookie, return to the player portal and enter its original table/code; active tables can recover during play.

## Roll back a bad revision

Record the last rehearsed revision before the event. If a new deployment fails, send all traffic back to that known compatible revision:

```bash
gcloud run services update-traffic imposter-game --project=YOUR_PROJECT_ID \
  --region=YOUR_REGION --to-revisions=KNOWN_GOOD_REVISION=100
```

Only roll back to a revision compatible with the authoritative runtime schema and the same signing secret. The old browser-only architecture is not a safe fallback for a live round. Preserve Supabase state and recheck readiness, player recovery and projector updates after rollback.
