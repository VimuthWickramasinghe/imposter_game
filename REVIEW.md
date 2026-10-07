# Code and reliability review — 7 October 2026

The repository was cloned into the Imposter workspace from `VimuthWickramasinghe/imposter_game`, starting at commit `7a584df7e65fa86d96349f2dfaebcf1ef3a75912`. Changes are on the local `fix/session-reliability` branch. The reviewed areas include all application pages, shared state, database helpers and schema, PDF slips, runtime configuration, dependencies, Docker, and both deployment scripts.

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
