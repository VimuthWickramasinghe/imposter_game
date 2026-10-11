<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Imposter Game — Architecture and Agent Guide

## 1. Purpose & Verified Scale

The **Imposter Game** is a real-time, server-authoritative multiplayer deduction game designed for physical events. Participants sit in teams, use a printed team number and four-letter access code to check in, share 1 to 3-word clues across three collections, and cast one vote per team. Hunters see the secret word; imposters see only a subtle hint.

- **Supported Setup**: **2 to 20 teams** (`min(1).max(20)`), **1 to 10 rounds**, and **1 to 19 imposters** per round.
- **Admission & Concurrency**: The server engine permits up to **200 registered participant devices** simultaneously. The automated reliability suite exercises up to 200 concurrent participants across two production app instances with simulated database latency, dropped responses, and instance restarts.
- **Workspaces & Hosted Branch**:
  - `c:\projects\IEEE\imposter_game_main` (**`main` branch**): **The authoritative production codebase hosted on Google Cloud Run**. All server-side persistence, deployments, and feature updates belong here.
  - `c:\projects\IEEE\imposter_game` (`Vimuth-bug-fix` worktree): Secondary worktree kept in sync for local TypeScript checks.

---

## 2. Stack & Ownership of State

- **Framework**: Next.js 16 App Router, React 19, TypeScript 5, Tailwind CSS v4, CSS Modules, `jspdf`, `qrcode`.
- **Runtime**: Node.js 22+ (Docker standalone build uses `node:22-alpine`).
- **Database & Hosting**: Supabase PostgreSQL holds the shared authoritative state; Google Cloud Run (`asia-southeast1`) hosts the container; Google Cloud Secret Manager provides server configuration.
- **Core Modules** (in `c:\projects\IEEE\imposter_game_main`):
  - `src/lib/game-engine.ts`: Validates all actions with Zod, assigns roles, enforces 2–20 team bounds and the 200-device admission cap, and calculates scores. The server owns all authoritative game transitions.
  - `src/lib/game-repository.server.ts`:
    - **500ms In-Memory Read Cache**: Coalesces concurrent participant polling so 200+ phones read from Cloud Run RAM, resulting in at most 2 database reads/sec per instance.
    - **20ms Atomic Write Batching**: Coalesces concurrent joins, clue submissions, and votes into a single atomic PostgreSQL RPC call (`imposter_commit_game_batch`).
    - **Optimistic Concurrency & Idempotency**: Tracks `version` and command `fingerprint` receipts so retries never duplicate joins, clues, or points.
  - `src/lib/game-client.ts`: Polls versioned snapshots every 1.0–1.5s with jitter, sends `If-None-Match` ETags (receiving 0-byte `304 Not Modified` responses when unchanged), retries writes with the same `requestId`, and refreshes on online/focus/visibility events.
  - `src/store/gameStore.tsx`: Adapts `GameClient` to React Context.
  - `src/lib/pdfGenerator.ts`: Generates borderless full-sheet A4 monochrome printable team slips with embedded QR codes (`qrcode`).

---

## 3. Database Schema & Persistence

- `game_runtime`: Stores the canonical live `state` (`jsonb`, ~40 KB for 200 players) and monotonic `version`.
- `game_runtime_commands`: Records `request_id`, `actor_key`, and `fingerprint` to guarantee idempotency.
- Transactional RPCs (`imposter_commit_game_state`, `imposter_inspect_game_commands`, `imposter_commit_game_batch`, `imposter_game_readiness`) are restricted strictly to `service_role`.
- Legacy tables (`game_teams`, `round_plans`) are imported once when no live runtime state exists.
- Apply both migrations in `supabase/migrations/` in filename order to an existing project, or `supabase_schema.sql` to a new project.

---

## 4. Pages, APIs & UI Features

| Route | Purpose | Key Features |
| :--- | :--- | :--- |
| `/` | **Mobile Check-In** | Team number + 4-letter code entry, 1-click saved device session resume (`Rejoin Team`), how-to-play guide. *(Host Admin button removed from participant landing page).* |
| `/participants` | **Player Screen** | Private role reveal (Secret Word vs. Hint), 1–3 word clue input with real-time duplicate/secret-word warning modal (allows flexible override submission), one table vote, round results. |
| `/display` | **Projector Display** | Fullscreen hall view: live check-in counter, scannable QR code (enlarge modal button removed), **cumulative multi-column collection clues table** (shows Collection 1, Collection 2, and Collection 3 side-by-side as the round progresses), secret vote progress, reveal breakdown, leaderboard, and tied-winner prize spin wheel. |
| `/admin` | **Host Control Center** | Server-authenticated host panel: Team Setup (2–20 teams, code management, borderless PDF slip download), Round Planner (1–10 rounds), Lobby Monitor, and Live Round Controls. |
| `/api/game` | **Game Engine API** | Serves ETag-cached role-specific snapshots (`GET`) and executes batched, idempotent game actions (`POST`). |
| `/api/session` | **Host Auth API** | Validates `ADMIN_USERNAME` / `ADMIN_PASSWORD` and issues a signed `HttpOnly` cookie. |
| `/api/health` | **Readiness Probe** | Verifies configuration, database connectivity, runtime row, and RPC permissions (`status: ready`). |
| `/api/config` | **Runtime Config** | Serves public `loginUrl` (`https://imposters.keyblocks.org`) and `storage` mode (`supabase`). |
| `/api/qr` | **QR Generator** | Generates SVG QR codes for the configured join URL. |

---

## 5. Printable Team Slips (`src/lib/pdfGenerator.ts`)

- **Borderless Full A4 Sheet**: Utilizes 100% of the $210\text{ mm} \times 297\text{ mm}$ A4 page in a 2-column × 4-row grid (8 slips per page, $105\text{ mm} \times 74.25\text{ mm}$ per cell; 20 teams fit on 3 pages).
- **4 Straight Cutting Trims**: Continuous straight dashed cut traces across the page (1 vertical cut at $x = 105\text{ mm}$, 3 horizontal cuts at $y = 74.25, 148.5, 222.75\text{ mm}$) allow separating all 8 slips with 4 straight cuts.
- **Rounded Corner Cards**: Inside each straight-cut cell, the printed card retains rounded corners ($r = 3.5\text{ mm}$) with safe insets so straight cuts never clip the card border.
- **Monochrome High-Contrast Layout**:
  - Header Banner: **`Imposter Game - Team {X}`** on the left and **`TEAM SLIP`** on the right (no `"IEEE"` or `"OFFICIAL"` text).
  - Auth Box: Left column labeled **`TEAM NUMBER`** displaying **only the number** (no `"Table"` word or `"1."` prefix); right column labeled **`4-LETTER CODE`** (no `"2."` prefix).
  - Bottom Section: Portal URL (`https://imposters.keyblocks.org`), concise 3-step team instructions, and a crisp $21\text{ mm} \times 21\text{ mm}$ **QR Code** (`SCAN TO JOIN`).

---

## 6. Confirmed Voting & Scoring Rules

- Every active team gets one vote per round (cannot vote for itself or an eliminated team).
- **Imposter Caught**:
  - Each Hunter team that correctly votes for an imposter receives **+1 point**.
  - **Fastest Hunter Bonus**: The first hunter team whose server-accepted vote identifies an imposter wins the round and receives **+1 extra bonus point** (**+2 points total**).
- **Imposter Survives**:
  - If no hunter team correctly votes for an imposter, the imposters survive, win the round, and each receive **+3 points**.
- **Tiebreaker**: Tied top scores at the end of the game can use the `/display` interactive prize spin wheel.

---

## 7. Event Facilitator Script (`script.md`)

- `script.md` provides the complete word-for-word MC script and 13 presentation slides covering:
  - **Phase 0**: Audience warm-up & vocal acclimation (*"Hello" → "Hi"*, *"Hi" → "Hello"*, *"Are you ready?"*).
  - **Phase 1**: 1-member-per-team QR / portal check-in walkthrough.
  - **Phase 2**: Core rules & roles (Hunters vs. Imposters).
  - **Phase 3**: Non-technical practice walkthrough using a food example (`PIZZA`).
  - **Phase 4**: System duplicate/similar clue warning explanation (informing teams they are allowed to click *"Submit Anyway"*).
  - **Phase 5**: Pro techniques for Hunters and Imposters.
  - **Phase 6–8**: Live interactive floor roaming across Collections 1–3, Voting & Points breakdown (+2 Fastest Hunter, +1 Correct Hunter, +3 Imposter Survival), and Grand Finale.

---

## 8. Live Production Cloud Run Environment

- **GCP Project ID**: `imposter-510904`
- **Region**: `asia-southeast1` (Singapore)
- **Service Name**: `imposter-game`
- **Active Revision**: `imposter-game-00007-xfx`
- **Custom Domain**: `https://imposters.keyblocks.org`
- **Endpoints**:
  - Player Portal: `https://imposters.keyblocks.org`
  - Host Admin Panel: `https://imposters.keyblocks.org/admin`
  - Hall Projector Display: `https://imposters.keyblocks.org/display`
  - Readiness Check: `https://imposters.keyblocks.org/api/health`
  - Runtime Config: `https://imposters.keyblocks.org/api/config`
- **Cloud Run Specs**: 2 vCPU, 2 GiB RAM, `minScale: 1`, `maxScale: 5`, `containerConcurrency: 100` (500 concurrent requests capacity), Startup CPU Boost enabled.
- **Secret Manager Secrets**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `LOGIN_URL` (`https://imposters.keyblocks.org`).

### One-Command Deployment (from `c:\projects\IEEE\imposter_game_main`)
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy-gcp.ps1 -ProjectId imposter-510904 -Region asia-southeast1 -SkipPrompts
```
