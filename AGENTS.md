<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# IEEE Imposter Game — Architecture and Agent Guide

## Purpose and verified scale

This is a multiplayer deduction game for a physical event. Participants sit at tables, use a printed table number and four-letter code to check in, share up to three-word clues across three collections, then cast one vote per table. Hunters see the secret word; imposters see a hint.

The supported setup is two to sixteen tables and one to ten rounds. The reliability suite exercises one hundred participants across sixteen tables and two production app instances. The admission guard permits up to two hundred registered devices. Do not claim larger production capacity without testing it on the deployed environment.

## Stack and ownership of state

- Next.js 16 App Router, React 19, TypeScript, Tailwind CSS and CSS modules.
- Node.js 22 or newer is required by the Supabase SDK; Docker uses Node 22.
- Supabase PostgreSQL is the shared production database. Google Cloud Run hosts the app; Secret Manager provides server configuration.
- `src/lib/game-engine.ts` validates actions, assigns roles and calculates scores. The server owns all authoritative game transitions.
- `src/lib/game-repository.server.ts` batches commands, checks database versions, and persists command receipts. Different instances replay conflicts against the latest state instead of overwriting it.
- `src/lib/game-client.ts` polls versioned snapshots, ignores older replies, retries writes with the same request ID, preserves the last view during outages, and refreshes on online/focus/visibility events.
- `src/store/gameStore.tsx` adapts the client to React context. Its actions send commands; it does not broadcast entire mutable game snapshots.
- Countdown display is derived from a shared deadline and server clock offset. Never add per-device countdown writes.

## Database

`game_runtime` stores the canonical live state and version. `game_runtime_commands` records request IDs, actor keys and fingerprints so a retry cannot duplicate a join, advance, reset or score award. The checked-in transactional functions are limited to `service_role`.

Existing `game_teams` and `round_plans` are imported once when no live state exists. Legacy tables are retained, but browser access is removed by the reliability migration. Current setup, participants, clues, votes, rounds, scores and deadlines are stored in the authoritative runtime record.

Apply both migrations in `supabase/migrations/` in filename order to an existing project or `supabase_schema.sql` to a new project. The SQL embedded in the host schema modal must remain identical to the full schema; a regression test checks it.

A single local development server can persist in `.imposter-data/runtime.json`. File mode is unsuitable for multiple instances and is rejected on Cloud Run. Local game state and test artifacts are ignored by Git.

## Pages and APIs

| Route | Purpose |
| --- | --- |
| `/` | Mobile check-in, validated session resume and active-table recovery |
| `/participants` | Private role, clue form, one table vote and results |
| `/display` | Public projector: attendance, QR, clues, secret vote progress, reveal, leaderboard and prize wheel |
| `/admin` | Host sign-in, table setup, round planning, check-in, timers and game controls |
| `/api/game` | Versioned role-specific snapshots and validated durable actions |
| `/api/session` | Server credential check and signed HttpOnly host cookie |
| `/api/health` | Read-only configuration/schema readiness; HTTP 503 with safe issue codes if setup is incomplete |
| `/api/config` | Runtime public login URL and storage mode |
| `/api/qr` | Locally generated QR SVG, with optional download for print or Cloud Storage |

Host setup stays locked until reset. At least two tables must check in. Tables that were not admitted cannot appear during a running game. The reset preserves table codes and plans, clears progress, and creates a new game ID so old actions and cookies cannot enter the next game automatically.

## Confirmed voting and scoring rules

- Every active table gets one vote. A table cannot vote for itself or an inactive table.
- The first hunter table whose accepted vote identifies an imposter wins that round. Several correct hunters do not become joint round winners. This is a first-correct rule, not a majority threshold.
- Correct hunter tables receive one point. The first correct hunter receives one extra point, two total.
- If no hunter correctly votes for an imposter, the imposters survive, win the round and each receive three points.
- An imposter voting for another imposter does not qualify as a correct hunter.
- Vote ordering and score awards are persisted. Repeated votes and retries cannot rewrite the first-correct winner or award scores twice.
- Scores carry across rounds. The final leaderboard uses total points. A tied top score can use the display's uniform prize wheel to pick a prize recipient; the wheel does not alter game scores.

## Privacy and security invariants

Check host credentials on the server, and authorize every host action. Passwords never belong in game state or browser storage. Participant actions must match the signed player identity and current game, round, collection and phase.

Public and player snapshots must hide other roles, table codes and future words. Before reveal, display only whether other tables have voted, not their targets. Players may see their own submitted vote. The projector always receives the public view, even in a browser with a host cookie.

Use the same `SESSION_SECRET` on all instances. Never place `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, or `SESSION_SECRET` behind a `NEXT_PUBLIC_` variable. Do not restore the old full-state realtime broadcast or plaintext legacy cache.

## Cloud Run configuration

Required server variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, `SESSION_SECRET`. `ADMIN_USERNAME` defaults to `admin`. `LOGIN_URL` optionally specifies the public player landing URL; otherwise runtime config uses the public host. It must point to the player portal, not `/admin`.

Deployment scripts preserve existing secret values, pin numeric versions, check build IAM, clear incompatible prior container overrides, and verify health/game APIs. Secret changes require a new revision. They do not grant IAM automatically.

Both deployment scripts use two vCPU, two GiB memory, one warm instance, a maximum of five instances, request concurrency one hundred, and a sixty-second timeout. Shared database state and cookies support instance changes without session affinity.

The QR is generated by the application and follows the configured domain. The enlarged QR view offers an SVG download for an optional Cloud Storage bucket copy. Supabase remains the game database.

Upgrade between games: old browser-only live rounds cannot be imported automatically. All old tabs must reload and participants rejoin once. See `GCP_DEPLOY_GUIDE.md`, `HOSTING_TROUBLESHOOTING.md`, `EVENT_RUNBOOK.md` and `.env.example` for the coordinated database and configuration rollout.

## Verification

Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:hosting`, `npm run test:load`, and `npm run test:e2e`. Browser tests require `npx playwright install chromium`.

The load harness starts separate production servers against the real checked-in SQL running in a local PostgreSQL-compatible fixture. It simulates database latency, one hundred joins, repeated logins, dropped commit replies, concurrent clues and votes, outages, server restart, and a complete three-round game. It never uses the production Supabase project.

Browser checks cover mobile recovery, failed clue saves, session reloads, PDF downloads, host timers, a 1920×1080 one hundred player display, custom-domain QR decoding and export, every display phase, clue spotlighting and the prize wheel. Tests verify role/scoring invariants for every supported table count.

No local result guarantees event Wi-Fi or cloud behavior. The deployed service still needs a rehearsal. Production dependency audit is clean; the known development-only braces/ESLint glob advisory is documented in `REVIEW.md`.
