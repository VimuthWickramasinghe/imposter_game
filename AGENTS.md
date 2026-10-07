<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# IEEE Imposter Game - Project Architecture & Agent Guide

## 1. Project Overview
The **IEEE Imposter Game** is a real-time, interactive multiplayer deduction game designed for large-scale physical events (e.g., IEEE tech symposiums, workshops, and orientation days with 50–500+ participants).

- **Game Premise**:
  - Participants sit in tables/teams (e.g., Table 1 to Table 20+).
  - Teams check in using their table number and a printed 4-letter access code.
  - In each round, **Hunters** are shown a secret technical term (e.g., `MICROCONTROLLER`, `OSCILLOSCOPE`).
  - One or more secret **Imposters** receive only a subtle hint (e.g., *"It controls small things intelligently"*).
  - During discussion, each table submits 1 to 3-word clues across 3 clue collection phases.
  - Hunters try to prove they know the word without revealing it to the imposter. The imposter tries to blend in.
  - After clue collections, tables vote to catch the imposter. Scores are calculated, leaderboards update, and winners are crowned.

---

## 2. Tech Stack & Infrastructure
- **Framework**: Next.js 16 (App Router, Turbopack, React 19).
- **Styling**: Tailwind CSS v4, Lucide Icons, Canvas-Confetti.
- **State & Realtime Sync**:
  - React Context + Custom Reducer Hook (`gameContext`, `gameStore`).
  - **Cross-device real-time sync**: Supabase Realtime Broadcast (`imposter_game_realtime_sync`).
  - **Cross-tab sync on host**: Native `BroadcastChannel` API + `localStorage` fallback.
- **Persistent Database**: Supabase PostgreSQL:
  - `game_teams`: Stores team numbers, persistent 4-letter codes, team names, pairings.
  - `team_submissions`: Stores clue submissions per round, collection, and timestamp.
- **Cloud Hosting & Deployment**:
  - **Google Cloud Run**: Autoscaling container (2 vCPU, 2 GiB RAM, 2 min warm instances, concurrency 100).
  - **Google Cloud Secret Manager**: Secure storage for `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `LOGIN_URL`.
  - **Dockerfile**: Multi-stage lightweight Node Alpine build (standalone output).

---

## 3. Key Pages & Routes

| Route | Purpose | Audience |
| :--- | :--- | :--- |
| `/` | **Landing Page / Mobile Check-In**: Table number + 4-letter code entry, device memory rejoin button, how-to-play guide. | Participants |
| `/participants` | **Player Screen**: Role reveal (Secret Word vs. Hint), clue input form with real-time validation, warning modal, voting interface, results. | Mobile players at tables |
| `/display` | **Projector Display**: Fullscreen live view for hall projector. Shows check-in counts, round timeline, collection clues matrix, voting breakdown, tied-winner spin wheel. | Entire Hall / Audience |
| `/admin` | **Host Control Center**: Tabbed control panel for event organizers. | Game Admins / MCs |
| `/api/config` | Serves public environment configuration safely at runtime. | App initialization |

---

## 4. Admin Control Center Tabs (`/admin`)

1. **Tab 1: Team Setup (`TeamSetupTab`)**:
   - Configure total tables (e.g., 4 to 20+).
   - Generate, view, edit, or regenerate random 4-letter access codes (`generate4LetterCode()`).
   - Sync codes to/from Supabase database (`saveTeamsToDatabase()`, `loadTeamsFromDatabase()`).
   - Generate printable slip sheets with QR codes and table numbers.
2. **Tab 2: Round Planner (`RoundPlannerTab`)**:
   - Configure total rounds (1 to 10).
   - Set secret word, hint, and number of imposters per round.
3. **Tab 3: Game Startup & Player Lobby (`GameStartupTab`)**:
   - Real-time monitor of checked-in players per table.
   - Device recognition ensures multi-device check-ins are deduplicated.
   - **Start Game (Round 1)**: Automatically eliminates tables that did not have any checked-in players. Locks Tabs 1–3 and starts Round 1.
4. **Tab 4: Live Status & Controls (`LiveStatusTab`)**:
   - Active round timer (Start, Pause, Reset, Bell sound triggers).
   - Collection phase advancement (Collection 1 → 2 → 3).
   - Open voting phase when clues are submitted.
   - Reveal Round Results (caught vs. survived, points breakdown, top teams).
   - Advance to Next Round or Final Winner Reveal (with spin wheel for ties).
   - Reset Game progress (preserves team codes and planner configuration).

---

## 5. Scoring & Rules Engine
- **Imposter Survives** (Not identified by majority): Imposter gets **+3 points**.
- **Imposter Caught**:
  - Each Hunter team that correctly voted for an imposter gets **+1 point**.
  - **Fastest Hunter Bonus**: The first hunter team to cast the correct vote gets **+1 extra bonus point** (+2 points total).
- **Tie Resolution**: If multiple teams tie for 1st place in the final reveal, the Projector Display renders an interactive Canvas Spin Wheel to randomly pick the champion.

---

## 6. Realtime Architecture & Conflict Prevention
In [`src/store/gameStore.tsx`](file:///c:/projects/IEEE/imposter_game/src/store/gameStore.tsx):
- **Monotonic State Versioning**: Every state update increments `stateVersion` and stamps `updatedAt`.
- **Broadcast Conflict Guard**: Incoming `STATE_UPDATE` broadcasts from other devices/tabs are ignored if:
  - The incoming state is older than the current local `stateVersion`.
  - The incoming state is unstarted (`!isGameRunning && currentRound === 0`) while the host has an active game in progress.
- **Device Memory**: Each player device receives a persistent `imposter_device_id`. If a user navigates back to `/`, a prominent **"⚡ Rejoin Table X (Saved Device)"** button allows 1-click re-entry without re-entering the code or creating duplicate participant counts.

---

## 7. Deployment & Operations Guide

### Environment Variables (`.env`)
```env
NEXT_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-anon-key>
LOGIN_URL=https://<your-app-domain>/admin
PORT=8080
```

### One-Click GCP Cloud Run Deployment
Run from PowerShell at project root:
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy-gcp.ps1 -ProjectId imposter-510904 -SkipPrompts
```
The script automatically:
1. Enables Cloud Run, Artifact Registry, Cloud Build, and Secret Manager.
2. Synchronizes secrets to Secret Manager.
3. Builds the production container using the multi-stage Dockerfile.
4. Deploys to Cloud Run with 2 vCPU, 2 GiB RAM, Min 2 Warm instances, and Concurrency 100.

