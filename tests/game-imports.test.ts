import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { SupabaseStorage } from '../src/lib/game-repository.server';
import { applyGameAction, projectGameState } from '../src/lib/game-engine';
import { host } from './fixtures';

const teams = [
  { team_number: 1, team_code: 'AAAA', team_name: 'Table One' },
  { team_number: 2, team_code: 'BBBB', team_name: 'Table Two' },
];
const plan = { round_number: 1, word: 'CAPACITOR', hint: 'Stores energy', num_imposters: 1 };
function legacyStorage(teamRows: unknown[] = teams, roundRows: unknown[] = [plan]) {
  const requests: string[] = [];
  const client = createClient('https://fixture.supabase.co', 'fixture-key-only', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input, init) => {
      assert.equal(init?.method || 'GET', 'GET', 'Legacy import must not change saved rows');
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      requests.push(path);
      assert.ok(['/rest/v1/game_teams', '/rest/v1/round_plans'].includes(path));
      return new Response(JSON.stringify(path.endsWith('game_teams') ? teamRows : roundRows), { headers: { 'Content-Type': 'application/json' } });
    } },
  });
  return { storage: new SupabaseStorage(client), requests };
}

test('legacy imports preserve clues and codes while numbering sparse rounds sequentially', async () => {
  const { storage } = legacyStorage([
    { ...teams[0], team_code: ' aaaa ', team_name: ' Table One ' }, teams[1],
  ], [
    { ...plan, round_number: 2, num_imposters: null },
    { round_number: 5, word: 'ALGORITHM', hint: 'Steps to solve a problem' },
  ]);
  let state = await storage.seed();
  assert.equal(state.generatedTeams[0].teamCode, 'AAAA'); assert.equal(state.generatedTeams[0].teamName, 'Table One');
  assert.deepEqual(state.roundPlans.map(p => p.roundNumber), [1, 2]);
  assert.deepEqual(state.roundPlans.map(p => p.numImposters), [1, 1]);
  assert.deepEqual(state.roundPlans.map(p => p.word), ['CAPACITOR', 'ALGORITHM']);
  for (const team of state.generatedTeams) state = applyGameAction(state, { type: 'join', deviceId: `device-${team.teamNumber}`, teamNumber: team.teamNumber, code: team.teamCode }, { role: 'public' });
  state = applyGameAction(state, { type: 'startGame' }, host);
  state = applyGameAction(state, { type: 'openVotingPhase', roundNumber: 1 }, host);
  state = applyGameAction(state, { type: 'revealRoundResults', roundNumber: 1 }, host);
  assert.equal(projectGameState(state, { role: 'public' }).roundPlans[0].word, 'CAPACITOR');
  state = applyGameAction(state, { type: 'advanceToNextRound', roundNumber: 1 }, host);
  assert.equal(state.rounds[1].word, 'ALGORITHM');
});

test('empty legacy tables retain the valid default setup', async () => {
  const state = await legacyStorage([], []).storage.seed();
  assert.equal(state.generatedTeams.length, 4); assert.equal(state.roundPlans.length, 3);
  assert.deepEqual(state.roundPlans.map(p => p.roundNumber), [1, 2, 3]);
});

test('unsupported legacy setup reports corrective instructions without dropping rows', async t => {
  const scenarios = [
    { label: 'one table', tables: [teams[0]], rounds: [plan], message: /Cannot import existing table setup/ },
    { label: 'table outside supported numbers', tables: [teams[0], { ...teams[1], team_number: 17 }], rounds: [plan], message: /Cannot import existing table setup/ },
    { label: 'duplicate table codes', tables: [teams[0], { ...teams[1], team_code: 'AAAA' }], rounds: [plan], message: /Cannot import existing table setup/ },
    { label: 'invalid code', tables: [teams[0], { ...teams[1], team_code: '1234' }], rounds: [plan], message: /Cannot import existing table setup/ },
    { label: 'too many rounds', tables: teams, rounds: Array.from({ length: 11 }, (_, i) => ({ ...plan, round_number: i + 1 })), message: /Cannot import existing round plans/ },
    { label: 'empty word', tables: teams, rounds: [{ ...plan, word: ' ' }], message: /Cannot import existing round plans/ },
    { label: 'invalid imposter count', tables: teams, rounds: [{ ...plan, num_imposters: 0 }], message: /Cannot import existing round plans/ },
    { label: 'invalid source round number', tables: teams, rounds: [{ ...plan, round_number: -1 }], message: /Cannot import existing round plans/ },
    { label: 'duplicate source round numbers', tables: teams, rounds: [plan, { ...plan }], message: /Cannot import existing round plans/ },
  ];
  for (const scenario of scenarios) await t.test(scenario.label, async () => {
    const { storage } = legacyStorage(scenario.tables, scenario.rounds);
    await assert.rejects(() => storage.seed(), error => {
      assert.ok(error instanceof Error); assert.match(error.message, scenario.message);
      assert.match(error.message, /Correct .+ in Supabase and retry; no saved rows were changed/);
      return true;
    });
  });
});
