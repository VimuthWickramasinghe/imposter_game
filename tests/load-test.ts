import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { GameAction } from '../src/lib/game-engine';
import type { GameState } from '../src/lib/game-model';
import { TestEnvironment, testPassword } from './helpers/environment';

type Payload = { state: GameState; version: number; session: { id: string; teamNumber: number; gameId: string } | null };
type Client = { id: string; teamNumber: number; cookie: string; server: number; etag?: string };
const participantCount = Number(process.env.TEST_PARTICIPANTS ?? 100);
if (!Number.isInteger(participantCount) || participantCount < 16 || participantCount > 200) {
  throw new Error('TEST_PARTICIPANTS must be an integer from 16 to 200 so all sixteen tables are represented within the admission limit.');
}
const environment = new TestEnvironment(Number(process.env.TEST_DATABASE_LATENCY_MS || 75));
let gameId = '';
let hostCookie = '';
const timings: Record<string, number[]> = {};

async function command(action: GameAction, client?: Client, requestId = randomUUID(), expectedStatus = 200): Promise<Payload> {
  const started = performance.now();
  const body = JSON.stringify({ requestId, gameId, action });
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(`${environment.urls[client?.server ?? 0]}/api/game`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: client?.cookie || hostCookie }, body, signal: AbortSignal.timeout(10000),
    });
    if (response.status >= 500 && attempt < 3) { await new Promise(resolve => setTimeout(resolve, 100 * 2 ** attempt)); continue; }
    const data = await response.json();
    assert.equal(response.status, expectedStatus, `${action.type}: ${JSON.stringify(data)}`);
    const cookie = response.headers.get('set-cookie');
    if (client && cookie) client.cookie = cookie.split(';')[0];
    (timings[action.type] ??= []).push(performance.now() - started);
    return data as Payload;
  }
  throw new Error('Retry limit exceeded');
}
async function state(server = 0): Promise<Payload> {
  const response = await fetch(`${environment.urls[server]}/api/game?audience=admin`, { headers: { Cookie: hostCookie } });
  assert.equal(response.status, 200); return await response.json() as Payload;
}
async function poll(client: Client) {
  const response = await fetch(`${environment.urls[client.server]}/api/game`, { headers: { Cookie: client.cookie, ...(client.etag ? { 'If-None-Match': client.etag } : {}) } });
  assert.ok(response.status === 200 || response.status === 304);
  if (response.status === 200) {
    const data = await response.json() as Payload;
    assert.equal(data.session!.id, client.id); assert.equal(data.session!.teamNumber, client.teamNumber);
    assert.equal(data.state.isAdminLoggedIn, false);
    client.etag = response.headers.get('etag') || undefined;
  }
}

async function run() {
try {
  await environment.start(2);
  const badLogin = await fetch(`${environment.urls[0]}/api/session`, { method: 'POST', body: JSON.stringify({ username: 'anyone', password: '1234' }) });
  assert.equal(badLogin.status, 401);
  const login = await fetch(`${environment.urls[0]}/api/session`, { method: 'POST', body: JSON.stringify({ username: 'admin', password: testPassword }) });
  assert.equal(login.status, 200); hostCookie = login.headers.get('set-cookie')!.split(';')[0];
  gameId = (await state()).state.gameId;
  const setup = await command({ type: 'setNumTeams', count: 16 });
  await command({ type: 'setNumRounds', count: 3 });
  const clients: Client[] = Array.from({ length: participantCount }, (_, i) => ({ id: randomUUID(), teamNumber: i % 16 + 1, cookie: '', server: i % 2 }));
  // Drop a database commit acknowledgement after it has actually committed.
  // Retried HTTP commands must return success without creating duplicate players.
  environment.database.dropBatchReplies = 1;
  await Promise.all(clients.map(client => command({ type: 'join', teamNumber: client.teamNumber, code: setup.state.generatedTeams[client.teamNumber - 1].teamCode, deviceId: client.id }, client)));
  const storedRoster = await environment.database.db.query<{ count: number }>("SELECT jsonb_array_length(state->'participants') AS count FROM public.game_runtime");
  assert.equal(storedRoster.rows[0].count, participantCount);
  let current = await state();
  assert.equal(current.state.participants.length, participantCount);
  assert.equal(new Set(current.state.participants.map(p => p.id)).size, participantCount);
  console.log(`PASS: ${participantCount} concurrent joins across two production app instances, including a lost commit response.`);

  await Promise.all(clients.map(client => command({ type: 'join', teamNumber: client.teamNumber, code: setup.state.generatedTeams[client.teamNumber - 1].teamCode, deviceId: client.id }, client)));
  assert.equal((await state()).state.participants.length, participantCount);
  console.log(`PASS: ${participantCount} repeated logins keep exactly ${participantCount} players.`);

  current = await command({ type: 'startGame' });
  assert.equal(current.state.teams.length, 16);
  await command({ type: 'resetTimer', roundNumber: 1, collectionNumber: 1, seconds: 3 });
  const timer = await command({ type: 'startTimer', roundNumber: 1, collectionNumber: 1 });
  const readsStarted = performance.now();
  let polls = 0;
  while (performance.now() - readsStarted < 5000) {
    await Promise.all(clients.map(poll)); polls += clients.length;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  current = await state();
  assert.equal(current.version, timer.version); assert.equal(current.state.timerRemaining, 0); assert.equal(current.state.timerFinished, true);
  console.log(`PASS: ${polls} participant polls; countdown expires without any countdown writes.`);

  for (let collectionNumber = 1; collectionNumber <= 3; collectionNumber++) {
    if (collectionNumber > 1) await command({ type: 'advanceToNextCollection', roundNumber: 1, collectionNumber: collectionNumber - 1 });
    await Promise.all(clients.map((client, i) => command({ type: 'submitAnswer', teamNumber: client.teamNumber, roundNumber: 1, collectionNumber, answer: `clue ${collectionNumber} player${i}` }, client)));
    current = await state(); assert.equal(current.state.submissions.length, 16 * collectionNumber);
  }
  console.log(`PASS: ${participantCount * 3} clue writes in three concurrent batches preserve one current clue for every table and collection.`);

  await environment.restart(1);
  await Promise.all(clients.map(poll));
  const restarted = await state(1);
  assert.equal(restarted.state.participants.length, participantCount); assert.equal(restarted.state.submissions.length, 48);
  console.log('PASS: restarting one app instance preserves every session, role and clue.');

  const beforeOutage = await state();
  environment.database.outage = true;
  await new Promise(resolve => setTimeout(resolve, 600));
  const unavailable = await fetch(`${environment.urls[0]}/api/game`, { headers: { Cookie: clients[0].cookie } });
  assert.equal(unavailable.status, 503);
  environment.database.outage = false;
  await Promise.all(clients.map(poll));
  assert.equal((await state()).version, beforeOutage.version);
  console.log('PASS: database outage returns a recoverable error and preserves sessions when service resumes.');

  current = await command({ type: 'openVotingPhase', roundNumber: 1 });
  const imposterId = current.state.rounds[0].imposterTeamId;
  const outcomes = await Promise.all(clients.map(async client => {
    const response = await fetch(`${environment.urls[client.server]}/api/game`, {
      method: 'POST', headers: { Cookie: client.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId, requestId: randomUUID(), action: { type: 'castVote', roundNumber: 1, voterTeamId: client.teamNumber, targetTeamId: client.teamNumber === imposterId ? imposterId % 16 + 1 : imposterId } }),
    });
    await response.json(); return response.status;
  }));
  assert.equal(outcomes.filter(s => s === 200).length, 16);
  assert.equal(outcomes.filter(s => s === 409).length, participantCount - 16);
  current = await state(); assert.equal(current.state.rounds[0].voteOrder.length, 16);
  assert.equal(Object.keys(current.state.rounds[0].votes).length, 16);
  const revealRequest = randomUUID();
  const revealed = await command({ type: 'revealRoundResults', roundNumber: 1 }, undefined, revealRequest);
  const repeated = await command({ type: 'revealRoundResults', roundNumber: 1 }, undefined, revealRequest);
  assert.equal(repeated.version, revealed.version);
  assert.equal(revealed.state.teams.reduce((sum, t) => sum + t.score, 0), 16);
  console.log(`PASS: ${participantCount} concurrent votes yield exactly 16 table votes; retries do not duplicate scores.`);

  for (let roundNumber = 2; roundNumber <= 3; roundNumber++) {
    await command({ type: 'advanceToNextRound', roundNumber: roundNumber - 1 });
    await Promise.all(clients.map(poll));
    await command({ type: 'openVotingPhase', roundNumber });
    await command({ type: 'revealRoundResults', roundNumber });
  }
  current = await command({ type: 'finishGame', roundNumber: 3 });
  assert.equal(current.state.phase, 'finished'); assert.equal(current.state.rounds.length, 3); assert.equal(current.state.submissions.length, 48);
  console.log('PASS: full three-round game finishes with all previous clues retained.');

  const oldGameId = gameId;
  current = await command({ type: 'resetGame' });
  assert.notEqual(current.state.gameId, oldGameId); assert.equal(current.state.generatedTeams.length, 16); assert.equal(current.state.participants.length, 0);
  const oldSession = await fetch(`${environment.urls[0]}/api/game`, { headers: { Cookie: clients[0].cookie } });
  assert.equal((await oldSession.json()).session, null);
  await command({ type: 'submitAnswer', teamNumber: clients[0].teamNumber, roundNumber: 3, collectionNumber: 1, answer: 'old clue' }, clients[0], randomUUID(), 409);
  console.log('PASS: reset invalidates old sessions and rejects delayed commands while preserving setup.');

  const metrics = Object.fromEntries(Object.entries(timings).map(([name, samples]) => {
    const sorted = [...samples].sort((a, b) => a - b);
    return [name, { requests: samples.length, p95Ms: Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]), maxMs: Math.round(sorted.at(-1)!) }];
  }));
  console.log(JSON.stringify({ participants: participantCount, instances: 2, simulatedDatabaseLatencyMs: environment.database.latencyMs, databaseCalls: environment.database.calls, batchWrites: environment.database.batchWrites, timings: metrics }, null, 2));
} finally { await environment.stop(); }

}
void run().catch(error => { console.error(error); process.exitCode = 1; });
