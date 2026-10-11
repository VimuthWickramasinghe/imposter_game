# Event runbook — Up to 20 Teams / 200 Devices

Use this with the actual Cloud Run service (`imposter-game` in `asia-southeast1`), Supabase project, public domain (`https://imposters.keyblocks.org`), projector, and event Wi-Fi. Follow [script.md](script.md) for the live MC facilitation script and slides.

## Before the event

- Finish [GCP_DEPLOY_GUIDE.md](GCP_DEPLOY_GUIDE.md). Confirm `https://imposters.keyblocks.org/api/health` returns HTTP 200, `ready`, `supabase`, and no issues.
- Confirm the deployed source is the updated `main` branch commit. Record project (`imposter-510904`), region (`asia-southeast1`), service (`imposter-game`), public URL (`https://imposters.keyblocks.org`), and deployed revision (`imposter-game-00007-xfx`). Keep the host password private and accessible to the host.
- Check Supabase is available and Cloud billing/quotas permit the configured service.
- Confirm Wi-Fi admits all participant phones without a captive portal expiring mid-game. Keep the host and projector connected reliably.
- Use `https://imposters.keyblocks.org` consistently for everyone. Scan the displayed or printed QR with both iPhone and Android; it must open `https://imposters.keyblocks.org`.
- Configure **2–20 teams** and all **1–10 rounds** before starting. Each round needs a word, hint, and a valid imposter count (1–19). Save edits before printing slips. Do not change the domain or codes after distributing slips.
- Click **Download Slips (PDF)** in `/admin`, print borderless on A4 (8 slips per page, 3 pages for 20 teams), separate with 4 straight cuts per page, and scan a printed QR code to verify. Ensure the 4-letter codes and team numbers match the host panel.

## Rehearse the full flow on the hosted service

Use a practice game before students arrive. Use several real phones, including Safari on iPhone and Chrome on Android. If practical, rehearse with the expected device count; the 200-device guard is not a tested production capacity promise.

1. Join at least two tables using their printed codes. Check attendance on host and projector. Reload a phone; it must stay at its table without increasing participant count.
2. Start a practice round. Hunters should see the secret word and imposters the hint. The projector must not expose roles or secret words before reveal.
3. Submit a clue of at most three words, wait for acknowledgement, and confirm it reaches the host and projector. Complete all three collections. Change collections only after everyone has had time to submit.
4. Test the shared timer, pause/resume and reload. All devices must show the same remaining deadline; timer expiry does not advance the phase automatically.
5. While actively playing, briefly disable a phone's network. Its last screen should remain visible with connection status. Reconnect, reload and confirm the same table/latest phase. Separately, test a failed clue save and verify the draft remains available to retry while the player page stays open. Reloading or changing phase/collection can discard an unsaved draft.
6. Open voting. Have two people at one table vote at the same time: one vote must persist; the other must receive the already-voted response. Test a self-vote is rejected. Before reveal, the projector shows progress without targets.
7. Verify a correct hunter wins; when several hunters correctly vote, the first **server-accepted** correct hunter is the round winner. Correct hunters get one point and the first gets one extra. Also rehearse a round with no correct hunter: imposters survive and each gets three points.
8. Reveal, advance a round, finish and check cumulative scores. If top scores tie, the projector's prize wheel can choose one prize recipient without changing scores.
9. Refresh the host/projector and confirm the state remains. Reset the practice game **before admission**; table codes and plans remain, progress clears, and players must join the new game.

Pause event admission if readiness, joins, saves, voting or recovery fails. Diagnose using [HOSTING_TROUBLESHOOTING.md](HOSTING_TROUBLESHOOTING.md) and repeat the failed rehearsal before starting.

## Host procedure during play

Keep `/admin` on the host laptop and `/display` fullscreen on the projector. Keep private host screens off the projector. Assign one person to monitor attendance and connection errors.

Admit all tables, confirm at least two checked in, then start. Tables not admitted at start cannot enter the running game. Multiple phones may represent one table; each table has one shared vote. A lost cookie can be recovered by entering the original active table/code at the landing page.

Announce each collection, allow acknowledged saves, then advance. Open voting when ready; allow time for all intended votes before revealing. The server's accepted ordering resolves near-simultaneous correct votes; a phone's tap time is not the tie-breaker. Scores are awarded once when the host reveals the round.

Advance and finish using the host's confirmation controls. Do not change setup, deploy code, rotate secrets, or press Reset during a live game. If the projector is refreshed, the public state recovers automatically.

## If something fails during the event

Pause instructions and let clients reconnect. Check `/api/health`, Wi-Fi access and cloud logs before changing anything. Retry failed saves after connectivity returns, keeping the player page open. An unsaved draft is held on that page; reloading or advancing phase/collection can discard it. Do not ask every player to rejoin while the service is unavailable.

If the projector/host network fails, switch to the rehearsed alternate connection and use the same hostname. Participants can recover to the persisted state once online. If a revision must be rolled back, use the recorded compatible revision and verify player recovery before continuing. Keep the database and signing secret unchanged.

After the game, save the final results before Reset. Reset starts a new game identity and clears progress while keeping the configured table codes and round plans.
