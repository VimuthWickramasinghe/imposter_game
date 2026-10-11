# Code and reliability review — 7 October 2026

The repository was cloned into the Imposter workspace from `VimuthWickramasinghe/imposter_game`, starting at commit `7a584df7e65fa86d96349f2dfaebcf1ef3a75912`. The initial reliability changes were merged into GitHub main in PR #1. The reviewed areas include all application pages, shared state, database helpers and schema, PDF slips, runtime configuration, dependencies, Docker, and both deployment scripts.

## Findings addressed

| Severity | Finding | Result |
| --- | --- | --- |
| Critical | Any nonempty username and password of at least four characters could enter the host panel. Login was checked only in the browser. | Host credentials are checked on the server; every host action requires a signed host cookie. Production requires an explicitly configured host password. |
| Critical | The full shared state included the admin password, table codes, secret words, future plans and all roles. Every device could replace that state. Legacy tables also allowed public reads and writes. | Passwords never enter game state; player and projector responses hide privileged information. The migration restricts database access to the server role. Old plaintext browser caches are removed on upgrade. |
| High | Concurrent phones broadcast complete stale snapshots, losing other joins, clues or votes. | The server validates individual actions against the latest shared state and commits with a database version check. Bursts are batched into transactional writes, with conflict retries across instances. |
| High | Live participants, round progress, votes, scores and deadlines had no shared durable record. A new or reconnected device could resume from an unrelated local snapshot. | The complete authoritative game state is persisted. Reloads and server restarts restore current state; old browser snapshots cannot replace it. |
| High | No initial-state handshake, recovery fetch, reconnect status, or missed-event replay existed for the realtime channel. | Clients poll versioned snapshots, refresh when online / focused / visible, show connection status, and retain their last screen and session during outages. |
| High | Login retries generated a new participant ID every time. | Device IDs and signed player sessions are stable; retrying or restoring an active table does not count the same browser twice. |
| High | Clue UI cleared input before confirming database success. Database helper failures returned unsuccessful result objects that callers ignored. | Clues and votes await an acknowledged durable command. Failed clues remain editable, show an error, and can be retried. |
| High | Votes from multiple people at the same table could replace one another or rewrite the first-correct ordering. | One valid vote per table is enforced atomically; self-votes and votes for inactive tables are rejected. Scoring keeps the original rules and cannot be awarded twice by retries. |
| High | Every device could run and rebroadcast the countdown; reloads stopped timers and background throttling changed elapsed time. | One server deadline determines elapsed time. Browsers render the countdown locally, including after reload, without countdown writes. |
| High | Docker used Node 20 while the installed Supabase packages require Node 22 or newer. Browser configuration was baked into the image and could ignore runtime project changes. | The container uses Node 22 and server credentials are read at runtime. Both deployment scripts mount the new private credentials. |
| Medium | Active-table recovery was blocked by the home page after the game started, even though the old store intended to allow it. | An active table can be restored using its printed code; eliminated tables stay locked out. |
| Medium | A host could start a game with one table, alter setup after finish, skip round limits or apply delayed commands to a different collection. | Phase, game ID, round, collection, ownership and minimum-table checks run on the server. Setup remains locked until reset. |
| Medium | Collection completion flags were not cleared, and advancing rounds removed clue history. | Flags follow the selected collection; earlier round and collection clues are retained. |
| Medium | A single-code regenerate button produced digits and then stripped them, sometimes leaving fewer than four letters. Initial plans also shared mutable default objects. | Generated codes contain four letters, defaults are isolated, and duplicate / incomplete setup is validated. |
| Medium | Reloading an active host screen could leave the setup tab selected; derived-state effects also failed lint checks. | Active games render the live tab after reload; unnecessary synchronization effects were removed. |
| Medium | Printed slips could use stale / incomplete codes or an unrelated fallback URL. PowerShell secret writes appended newlines. | Downloads flush pending edits and use acknowledged codes, reject incomplete codes, and resolve the visited public address. Secret writes preserve exact bytes. |

The browser checks also caught and corrected a hostname mismatch in the new origin validation. LAN addresses and HTTPS reverse proxies are now covered by regression tests, while cross-site writes remain rejected.

## Verification

- Lint, TypeScript checking, and a production build pass.
- All 37 regression tests pass. The suite covers PostgreSQL permissions and migrations, concurrent updates, command deduplication, local persistence, player recovery, action validation, phase transitions, scoring, deadlines, privacy and signed sessions.
- The production load test uses **90 participants, 16 tables, two actual Next.js server processes**, and the checked-in SQL functions running in a local PostgreSQL-compatible PGlite database behind a Supabase-compatible HTTP fixture.
- With **75 ms simulated latency per database request**, all 90 joins survived a dropped commit acknowledgement. Another 90 login attempts still left exactly 90 participants. The run processed 270 clue submissions, more than 1,500 participant polls, and 90 simultaneous voting attempts. Exactly 16 table votes were accepted; the other 74 attempts correctly received “already voted.”
- A server restart and a simulated database outage preserved sessions and clues. The complete three-round game finished, retained clue history, and a reset invalidated delayed commands from the previous game.
- In that local load run, the 95th percentile across initial and repeated joins was approximately **0.75 seconds**, including the injected failed response; clue writes were approximately **0.57 seconds**. These are local measurements with simulated latency, not production benchmarks.
- Mobile-sized Chromium browser checks pass for joining, offline recovery, failed save retry, preservation of unsaved clues, reloads, clearing and restoring cookies, host refresh, voting, reveal, stage privacy and reset. The actual PDF download is checked for a valid PDF header and the correct public login address.
- Production dependencies report **zero vulnerabilities** with `npm audit --omit=dev`.

## Remaining limitations and rollout

The live site and production Supabase / Cloud Run environment have not been changed or load-tested. No live server credentials were supplied. Local tests cannot guarantee the behavior of event Wi-Fi, a particular Supabase plan, Cloud Run scaling, real iOS / Android devices, or Safari. Rehearse on the deployed service before admitting the event participants.

Apply the database migration, configure the four server variables listed in `.env.example`, and deploy the updated build before using these changes online. All instances must share the same Supabase project and signing secret. Upgrade between games: the previous browser-only in-progress round is not automatically migrated, and existing tabs must reload and rejoin once. Existing team codes and round plans are imported on first server initialization.

The full development dependency audit still reports five high-severity entries in the ESLint glob dependency chain. They derive from the unpatched `braces` advisory [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm). This package is absent from the production dependency audit. Forcing npm's proposed major downgrade would replace the project's Next.js lint configuration rather than provide a patched braces release, so it was not applied.

Docker daemon, PowerShell, and cloud deployment execution are unavailable in this workspace. The Bash deployment script passes syntax validation; both scripts and the container configuration were reviewed. Node 22 is used for the verification run that matches the container's required runtime. QR generation now runs inside the application and supports SVG download for Cloud Storage or print.

## Display and game-rule follow-up

The projector screen now includes a compact 90-participant / 16-table layout, a custom-domain join address, a large QR view with SVG download, clue spotlighting, secret vote progress, all imposter tables on reveal, competition ranks on the leaderboard, and a uniform prize wheel. Independent QR decoding verifies the encoded target. Browser tests cover all phases, QR exports, mobile layout, 1920×1080 projection and keyboard dismissal of overlays.

Host controls now expose the shared timer, and the home page preserves one-click resume for a validated existing session. Incomplete future rounds are rejected before a game starts, and repeated starts preserve an already-running timer deadline. Role assignment and scoring are verified for every table count from two through sixteen and for one, three, or fifteen requested imposters, including clamping and first-correct bonuses. The confirmed rule is that the first correct hunter table wins the round; other correct hunters keep their ordinary point, and the first correct hunter receives the bonus. If no hunter votes correctly, the imposters survive and win.

The repository gained an upstream commit while this review was in progress. Its device recognition, active-host tab selection and rejoin improvements are preserved in the authoritative implementation; project architecture notes are updated to describe the actual server-backed design.


## Hosting and 100-participant follow-up — 8 October 2026

This review starts from main at `6fef6a4`. It includes application sessions and actions, legacy imports, server configuration, Supabase schema/permissions, both deployment scripts, source upload exclusions, the standalone artifact, and event instructions.

Additional findings addressed:

- Existing Cloud Run literal credential/domain variables cannot be replaced directly with secret references. The installed gcloud SDK reproduces the type collision. Scripts now remove literals and install pinned secrets in the same new revision.
- Existing command/argument overrides and a buildpack base-image setting can survive service updates and conflict with Docker's standalone entrypoint. Scripts explicitly reset them and use port 8080.
- Bash and PowerShell could continue after setup failures or grant overly broad IAM. Every native gcloud failure stops deployment, build/runtime identities are explicit, and IAM is inspected with actionable correction instructions rather than granted automatically.
- A domain was hardcoded in PowerShell, and an optional login URL could become a deployment requirement. Both scripts now preserve configured secrets and derive the public host when LOGIN_URL is absent.
- Environment secrets referenced `latest`; rotations could mix signing values across new instances. Revisions now pin enabled numeric versions, and docs explain redeployment and event rotation restrictions.
- Font downloads made builds depend on Google Fonts, and the landing page loaded another remote stylesheet. Licensed local Geist files remove those external dependencies.
- Invalid legacy table/round rows could initialize unsupported state. Imports now validate codes, bounds and uniqueness, normalize codes, renumber sparse rounds, and report corrective instructions without altering source rows.
- Browser use of AbortSignal.timeout could prevent polling and writes on older supported phones. A compatible AbortController helper now bounds requests and response-body reads.
- There was no real database readiness endpoint. `/api/health` validates server settings and calls a service-role-only, read-only SQL function checking both tables, the runtime record, every required RPC and each write/read privilege. Incomplete setup returns safe HTTP 503 diagnostics without touching state. Apply the new hosting-readiness migration as well as the original reliability migration.
- The host reveal label overstated the first-correct bonus; it now states +1 extra and two points total. Game scoring is unchanged.

Verification on Node 22:

- Lint, typecheck and all **80 regression tests** pass, including twelve isolated deployment-script regressions.
- A production standalone build with Next 16.3.8's supported webpack compiler passes. This local environment denies Turbopack's compiler worker socket even after escalation; the default Turbopack build and Linux Docker build are verified separately in GitHub CI before merging.
- The standalone hosting smoke test passes: read-only health before initialization, host sign-in, real HTTPS proxy headers and secure cookies, custom domain config/QR, all pages, compiled static/local fonts, public images, durable player join/resume, and safe misconfiguration responses without a crash loop.
- The load test passes with **100 participants, 16 tables, two production app processes and 75 ms simulated database latency**. One hundred repeated logins retain exactly 100 players. It exercises 1,600 polls, 300 clues, dropped commit responses, instance restart, database outage, 100 concurrent voting attempts, score deduplication, a complete three-round game, history retention and reset invalidation.
- Local p95 across 200 initial/repeated joins was **637 ms**; clue writes were **417 ms**. These fixture results are not Cloud Run/Supabase benchmarks.
- All three Chromium browser flows pass, including mobile recovery/retries/reloads, PDF export, host controls, a 100-player projector, every phase, decoded domain QR, spotlighting and prize selection.
- The current production dependency audit reports **zero vulnerabilities**.
- Bash script syntax passes. PowerShell is reviewed and guarded by static regression checks; a Windows PowerShell execution has not been performed locally.

A separate Linux AMD64 container CI job builds the real Dockerfile and runs `scripts/test-container.sh` with no database credentials. It verifies non-root startup on the Cloud Run port, safe readiness diagnostics, pages/static/fonts, public assets and QR export. Local Docker execution is unavailable because the daemon is not running. CI results are recorded with the release PR.

Live cloud verification is still separate: the signed-in gcloud account cannot access the repository's configured `imposter-510904` project. No production resources, secrets or database rows were changed. The user requested deployment from a teammate's laptop rather than signing this workspace into Google Cloud. TEAMMATE_DEPLOYMENT.md is the release handoff; GCP_DEPLOY_GUIDE.md, HOSTING_TROUBLESHOOTING.md and EVENT_RUNBOOK.md cover deployment and the physical-phone rehearsal. Existing local results do not guarantee venue Wi-Fi or deployed service behavior.

## Production Deployment, 20-Team Scale & Borderless PDF Slips — 9–11 October 2026

Following the reliability handoff, the `main` branch was updated and deployed directly to Google Cloud Run (`imposter-510904` / `asia-southeast1`, service `imposter-game`, custom domain `https://imposters.keyblocks.org`):

- **20-Team Support**: Increased maximum supported teams from 16 to **20** (and max imposters to 19) across `src/lib/game-engine.ts`, `src/lib/game-repository.server.ts`, `src/app/admin/page.tsx`, and `tests/game-engine.test.ts`.
- **Borderless Full-Sheet A4 B&W PDF Slips (`src/lib/pdfGenerator.ts`)**:
  - Redesigned to utilize 100% of the $210\text{ mm} \times 297\text{ mm}$ A4 sheet in a 2×4 grid (8 slips per page, $105\text{ mm} \times 74.25\text{ mm}$ per slip; 20 teams fit on 3 pages).
  - Uses **4 straight cutting traces** across the sheet (1 vertical center cut, 3 horizontal row cuts) while preserving rounded corners ($r = 3.5\text{ mm}$) on each printed slip card inside its cut cell.
  - Strictly high-contrast Black & White monochrome styling.
  - Header banner displays **`Imposter Game - Team {X}`** and **`TEAM SLIP`** (removed `"IEEE"` and `"OFFICIAL"`).
  - Auth Box displays **`TEAM NUMBER`** (number only, removed `"Table"` and `"1."` prefix) and **`4-LETTER CODE`** (removed `"2."` prefix).
  - Embeds a scannable $21\text{ mm} \times 21\text{ mm}$ QR code (`qrcode`) and portal text pointing to `https://imposters.keyblocks.org`.
- **Projector Display & Landing Page Refinements**:
  - Updated `/display` (`src/app/display/page.tsx`) to display submitted clues **cumulatively across all collections** (Collection 1, Collection 2, and Collection 3 shown side-by-side in a multi-column table) and removed the QR enlarge button.
  - Removed the Host Admin button from the participant landing page (`src/app/page.tsx`).
- **Event Facilitator Script (`script.md`)**:
  - Created a comprehensive step-by-step MC script with 13 presentation slide layouts, audience vocal warm-up, 1-phone-per-team login walk-through, non-technical food practice round (`PIZZA`), duplicate word warning guidance, Hunter/Imposter techniques, and scoring rules.
- **Live Cloud Run Verification**:
  - Updated Secret Manager `LOGIN_URL` (version 2) to `https://imposters.keyblocks.org`.
  - Deployed revision `imposter-game-00007-xfx` serving 100% of traffic.
  - Verified `https://imposters.keyblocks.org/api/health` (`status: ready`, `storage: supabase`) and `https://imposters.keyblocks.org/api/config` (`loginUrl: https://imposters.keyblocks.org`).

