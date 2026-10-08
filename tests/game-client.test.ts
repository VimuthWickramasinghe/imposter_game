import assert from 'node:assert/strict';
import test from 'node:test';
import { GameClient } from '../src/lib/game-client';
import { initial } from './fixtures';
import { withRequestTimeout } from '../src/lib/request-timeout';

function reply(state = initial(), version = 1, session: unknown = null) {
  return new Response(JSON.stringify({ version, state, session, serverTime: Date.now() }), { headers: { ETag: `"${version}"`, 'X-Server-Time': String(Date.now()) } });
}
test('polls and saved actions work without AbortSignal.timeout on older browsers', async () => {
  const original = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
  let gets = 0; let posts = 0;
  const state = initial();
  const client = new GameClient('admin', async (_input, init) => {
    assert.ok(init?.signal instanceof AbortSignal);
    if (init?.body) { posts++; return reply({ ...state, numTeams: 8 }, 2); }
    gets++; return reply(state);
  });
  try {
    await client.refresh(); await client.send({ type: 'setNumTeams', count: 8 });
    assert.equal(gets, 1); assert.equal(posts, 1);
    assert.equal(client.getSnapshot().ready, true); assert.equal(client.getSnapshot().connection, 'connected');
    assert.equal(client.getSnapshot().state.numTeams, 8);
  } finally {
    if (original) Object.defineProperty(AbortSignal, 'timeout', original); else Reflect.deleteProperty(AbortSignal, 'timeout');
  }
});
test('request timeout aborts a stalled operation and clears its timer after completion', async () => {
  await assert.rejects(() => withRequestTimeout(signal => new Promise<void>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true });
  }), 5), /Request aborted/);
  let completedSignal: AbortSignal | undefined;
  const value = await withRequestTimeout(async signal => { completedSignal = signal; return 'saved'; }, 5);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(value, 'saved'); assert.equal(completedSignal!.aborted, false);
});
test('offline refresh keeps the last table and resumes with current server state', async () => {
  const state = initial(); const session = { id: 'stable-id', teamNumber: 1, gameId: state.gameId };
  let offline = false;
  const client = new GameClient('player', async () => { if (offline) throw new Error('offline'); return reply(state, 2, session); });
  await client.refresh(); offline = true; await client.refresh();
  assert.equal(client.getSnapshot().connection, 'reconnecting');
  assert.equal(client.getSnapshot().session!.id, 'stable-id');
  assert.equal(client.getSnapshot().state.gameId, state.gameId);
  offline = false; state.phase = 'discussion'; await client.refresh();
  assert.equal(client.getSnapshot().connection, 'connected'); assert.equal(client.getSnapshot().state.phase, 'discussion');
});
test('lost command replies retry with exactly the same request ID', async () => {
  const state = initial(); const bodies: string[] = [];
  const client = new GameClient('admin', async (_input, init) => {
    if (!init?.body) return reply(state);
    bodies.push(String(init.body));
    if (bodies.length === 1) throw new Error('Reply lost after commit');
    return reply({ ...state, numTeams: 8 }, 2);
  });
  await client.refresh(); await client.send({ type: 'setNumTeams', count: 8 });
  assert.equal(bodies.length, 2); assert.equal(bodies[0], bodies[1]); assert.equal(client.getSnapshot().state.numTeams, 8);
});
test('permanent errors are surfaced without false success or unnecessary retries', async () => {
  let attempts = 0;
  const client = new GameClient('player', async (_input, init) => {
    if (!init?.body) return reply();
    attempts++; return new Response(JSON.stringify({ error: 'The collection has ended.' }), { status: 409 });
  });
  await client.refresh();
  await assert.rejects(() => client.send({ type: 'submitAnswer', roundNumber: 1, collectionNumber: 1, teamNumber: 1, answer: 'chip' }), /collection has ended/);
  assert.equal(attempts, 1); assert.equal(client.getSnapshot().error, 'The collection has ended.');
});
test('out-of-order polling responses cannot replace a newer command result', async () => {
  const state = initial(); let release: (() => void) | undefined; let initialGet = true;
  const client = new GameClient('admin', async (_input, init) => {
    if (init?.body) return reply({ ...state, currentRound: 2 }, 3);
    if (initialGet) { initialGet = false; return reply(state); }
    await new Promise<void>(resolve => { release = resolve; });
    return reply({ ...state, currentRound: 1 }, 2);
  });
  await client.refresh(); const stalePoll = client.refresh();
  await client.send({ type: 'advanceToNextRound', roundNumber: 1 }); release!(); await stalePoll;
  assert.equal(client.getSnapshot().state.currentRound, 2);
});
test('countdown renders locally and does not create any game write traffic', async () => {
  const state = { ...initial(), timerIsRunning: true, timerRemaining: 2, timerEndsAt: Date.now() + 1000 };
  let posts = 0;
  const client = new GameClient('player', async (_input, init) => { if (init?.body) posts++; return reply(state); });
  client.start();
  try {
    await new Promise(resolve => setTimeout(resolve, 1300));
    assert.equal(client.getSnapshot().state.timerRemaining, 0);
    assert.equal(client.getSnapshot().state.timerFinished, true);
    assert.equal(posts, 0);
  } finally { client.stop(); }
});
test('upgrade removes old plaintext game caches while preserving the new device ID', async () => {
  const values = new Map([['imposter_game_state_v2', 'old game cache'], ['imposter-team', 'old table code'], ['imposter-device-v3', 'new-device-id']]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    localStorage: { removeItem: (key: string) => values.delete(key) },
    get sessionStorage() { throw new Error('Storage is disabled'); },
  } });
  const client = new GameClient('player', async () => reply());
  try {
    client.start(); await client.refresh();
    assert.equal(values.has('imposter_game_state_v2'), false);
    assert.equal(values.has('imposter-team'), false);
    assert.equal(values.get('imposter-device-v3'), 'new-device-id');
    assert.equal(client.getSnapshot().ready, true);
  } finally {
    client.stop();
    if (original) Object.defineProperty(globalThis, 'window', original); else Reflect.deleteProperty(globalThis, 'window');
  }
});
