# IEEE Imposter Game

A Next.js game for one host, a stage display, and up to 16 tables. Multiple participants can join each table; the reliability suite exercises 100 participants across 16 tables and two app instances.

## Local development

Use Node.js 22 or newer.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The host panel is `/admin`, the player screen is `/participants`, and the stage display is `/display`. The local development host login is `admin` / `admin1234` unless overridden by environment variables.

Without cloud credentials, development state is persisted in `.imposter-data/runtime.json`. This mode supports phones connecting to the same development server; it is unsuitable for multiple server instances or Cloud Run. When visiting from a phone, use the computer's LAN address instead of localhost. Printed slips use the address the host visits unless `LOGIN_URL` is configured.

## Shared production state

For deployment from another laptop, start with [TEAMMATE_DEPLOYMENT.md](TEAMMATE_DEPLOYMENT.md).

1. Apply both files in `supabase/migrations/` in filename order in the existing Supabase project's SQL editor. For a new project, run `supabase_schema.sql` instead.
2. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, and `SESSION_SECRET` on the server. Generate the signing secret with `openssl rand -hex 32`. Every app instance must use the same signing secret and Supabase project.
3. Optionally configure `LOGIN_URL` for slips and the stage QR code; `ADMIN_USERNAME` defaults to `admin`.
4. Build and start with `npm run build` and `npm start`, or follow `GCP_DEPLOY_GUIDE.md`.

These credentials stay on the server. Browser Supabase keys are no longer needed. `.env.example` lists the supported variables.

The server imports the existing `game_teams` and `round_plans` tables once, when no live state exists. Later setup changes, participants, clues, votes, deadlines and scores live in the shared `game_runtime` record. Resetting a game preserves setup and creates a new game ID. An existing browser-only live round cannot be imported automatically: upgrade between games and have everyone reload and rejoin once.

## Reliability checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:hosting
npm run test:load
npx playwright install chromium
npm run test:e2e
npm audit --omit=dev
```

The load test starts two production servers against a local PostgreSQL-compatible database running the actual migration and RPCs. It simulates database latency, 100 simultaneous joins, repeated logins, dropped commit responses, 300 clues, 100 voting attempts, a server restart, a database outage, and a full three-round game. It never connects to the real Supabase project.

The hosting smoke test runs the actual standalone server layout used by Docker with an isolated database fixture. It checks readiness, runtime configuration, host and player sessions, HTTPS proxy handling, QR and local static/font assets. It does not build the Linux container.

The browser test exercises mobile-sized Chromium windows, offline recovery, failed saves, reloads, rejoining, PDF downloads, host controls, voting and the projector. GitHub Actions repeats these checks on Node 22.

## Game rules

Each active table gets one vote. The first hunter table to vote for an imposter wins the round. Additional correct hunter tables do not become joint round winners. Each correct hunter gets one point; the first correct hunter gets one additional point. When no hunter correctly identifies an imposter, each imposter receives three points. All planned rounds must have a word and hint before play begins. A tied final leaderboard can use the display's prize wheel, with an equal chance for each tied table.

## Projector display and QR

The display follows the current round automatically and provides a compact layout for 16 tables, QR enlargement, clue spotlighting, secret vote progress, a leaderboard and the prize wheel. Host controls provide the shared round timer. `LOGIN_URL` should point to the public player landing page, such as `https://game.your-domain.example`, rather than `/admin`.

The QR is generated locally by Cloud Run as an SVG, using the same runtime URL as the text link and printed slips. Open the enlarged QR and use **Download QR for print or Cloud Storage** to export it for a bucket or printed material. Supabase remains the game database. Bucket export instructions are in `GCP_DEPLOY_GUIDE.md`.

See [GCP_DEPLOY_GUIDE.md](GCP_DEPLOY_GUIDE.md) for hosting, [HOSTING_TROUBLESHOOTING.md](HOSTING_TROUBLESHOOTING.md) for deployment errors, [EVENT_RUNBOOK.md](EVENT_RUNBOOK.md) for the event rehearsal, and [REVIEW.md](REVIEW.md) for verification results and limits.
