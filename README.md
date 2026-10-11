# Imposter Game

A real-time, server-authoritative Next.js multiplayer deduction game for one host, a stage projector display, and **2 to 20 teams** (supporting up to **200 concurrent participant devices** across multiple Cloud Run instances).

- **Live Production URL**: `https://imposters.keyblocks.org`
- **Host Admin Panel**: `https://imposters.keyblocks.org/admin`
- **Stage Projector Display**: `https://imposters.keyblocks.org/display`
- **MC Facilitator Script & Slides**: [script.md](script.md)

> **Note on Branches**: The authoritative production release is on the **`main`** branch (`c:\projects\IEEE\imposter_game_main`).

## Local development

Use Node.js 22 or newer.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The host panel is `/admin`, the player screen is `/participants`, and the stage display is `/display`.

## High-concurrency architecture (200+ requests)

- **500ms In-Memory Snapshot Cache**: Participant polling requests (`GET /api/game`) are served from server RAM with `ETag` / `304 Not Modified` responses, capping Supabase reads at ≤ 2 queries/sec per instance.
- **20ms Atomic Batch Writes**: Simultaneous joins, clue submissions, and votes (`POST /api/game`) are coalesced into a single PostgreSQL RPC transaction (`imposter_commit_game_batch`).
- **Cloud Run Scaling**: Deployed in `asia-southeast1` (`imposter-510904`) with 2 vCPU, 2 GiB RAM, `containerConcurrency: 100`, and up to 5 instances (500 concurrent requests).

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
