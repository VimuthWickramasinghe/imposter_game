# Imposter Game

A real-time, server-authoritative Next.js multiplayer deduction game for one host, a stage projector display, and **2 to 20 teams** (supporting up to **200 concurrent participant devices** across multiple Cloud Run instances).

- **Live Production URL**: `https://imposters.keyblocks.org`
- **Host Admin Panel**: `https://imposters.keyblocks.org/admin`
- **Stage Projector Display**: `https://imposters.keyblocks.org/display`
- **MC Facilitator Script & Slides**: [script.md](script.md)

## Local development

Use Node.js 22 or newer.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The host panel is `/admin`, the player screen is `/participants`, and the stage display is `/display`. The local development host login is `admin` / `admin1234` unless overridden by environment variables.

Without cloud credentials, development state is persisted in `.imposter-data/runtime.json`. This mode supports phones connecting to the same development server; it is unsuitable for multiple server instances or Cloud Run. When visiting from a phone, use the computer's LAN address instead of localhost. Printed slips use `https://imposters.keyblocks.org` or the configured `LOGIN_URL`.

## Shared production state

For deployment from another laptop, start with [TEAMMATE_DEPLOYMENT.md](TEAMMATE_DEPLOYMENT.md).

1. Apply both files in `supabase/migrations/` in filename order in the existing Supabase project's SQL editor. For a new project, run `supabase_schema.sql` instead.
2. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, and `SESSION_SECRET` on the server. Generate the signing secret with `openssl rand -hex 32`. Every app instance must use the same signing secret and Supabase project.
3. Configure `LOGIN_URL` (set to `https://imposters.keyblocks.org` in production) for printed slips and the stage QR code; `ADMIN_USERNAME` defaults to `admin`.
4. Build and start with `npm run build` and `npm start`, or deploy to Google Cloud Run following [GCP_DEPLOY_GUIDE.md](GCP_DEPLOY_GUIDE.md).

These credentials stay on the server. Browser Supabase keys are no longer needed. `.env.example` lists the supported variables.

The server imports the existing `game_teams` and `round_plans` tables once, when no live state exists. Later setup changes, participants, clues, votes, deadlines and scores live in the shared `game_runtime` record. Resetting a game preserves setup and creates a new game ID.

## High-concurrency architecture (200+ requests)

- **500ms In-Memory Snapshot Cache**: Participant polling requests (`GET /api/game`) are served from server RAM with `ETag` / `304 Not Modified` responses, capping Supabase reads at ≤ 2 queries/sec per instance.
- **20ms Atomic Batch Writes**: Simultaneous joins, clue submissions, and votes (`POST /api/game`) are coalesced into a single PostgreSQL RPC transaction (`imposter_commit_game_batch`).
- **Cloud Run Scaling**: Deployed in `asia-southeast1` with 2 vCPU, 2 GiB RAM, `containerConcurrency: 100`, and up to 5 instances (500 concurrent requests).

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

## Game rules & printable slips

- **Teams**: 2 to 20 teams. Each active team gets one vote per round.
- **Scoring**:
  - **Imposter Caught**: Each correct Hunter team gets **+1 point**. The first Hunter team to submit a correct server-accepted vote wins the round and gets **+1 extra bonus point** (**+2 points total**).
  - **Imposter Survives**: If no Hunter team votes for the imposter, the imposter team survives and earns **+3 points**.
  - **Tiebreaker**: A tied final leaderboard can use the `/display` interactive prize spin wheel.
- **Borderless A4 Printable Slips (`src/lib/pdfGenerator.ts`)**:
  - Generates an edge-to-edge 2×4 grid (8 slips per A4 page; 20 teams on 3 pages) in high-contrast Black & White.
  - Separated using **4 straight cuts** across the page while preserving rounded corners on each printed card.
  - Includes header **`Imposter Game - Team {X}`** (`TEAM SLIP`), dedicated Auth Box with **`TEAM NUMBER`** (number only) and **`4-LETTER CODE`**, and a scannable **QR Code** pointing to `https://imposters.keyblocks.org`.

## Projector display & MC script

- **Projector Display (`/display`)**: Shows live team check-in progress, direct QR code, **cumulative multi-column clue tables** across Collections 1, 2, and 3, secret vote progress, round reveals, leaderboard, and the tiebreaker prize wheel.
- **Facilitator Script ([`script.md`](script.md))**: Step-by-step interactive MC script with audience warm-up, check-in instructions, non-technical practice round (`PIZZA`), duplicate word warning guidance, player strategies, and 13 presentation slides.

See [GCP_DEPLOY_GUIDE.md](GCP_DEPLOY_GUIDE.md) for hosting, [HOSTING_TROUBLESHOOTING.md](HOSTING_TROUBLESHOOTING.md) for deployment errors, [EVENT_RUNBOOK.md](EVENT_RUNBOOK.md) for the event rehearsal, and [REVIEW.md](REVIEW.md) for verification results.
