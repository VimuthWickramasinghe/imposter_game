import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { act, host, initial, join, started } from './fixtures';
import { actionSchema, projectGameState, projectTimer } from '../src/lib/game-engine';

test('joining validates table code and rejoining keeps one stable player', () => {
  const state = initial(); const id = randomUUID();
  const one = join(state, 1, id).state;
  assert.equal(join(one, 1, id).state.participants.length, 1);
  assert.throws(() => act(state, { type: 'join', teamNumber: 1, code: state.gameCode, deviceId: id }, { role: 'public' }), /Invalid/);
  assert.throws(() => act(state, { type: 'join', teamNumber: 16, code: 'AAAA', deviceId: id }, { role: 'public' }), /Invalid/);
});
test('game needs two checked-in tables; eliminated tables cannot reappear', () => {
  const one = join(initial(), 1).state;
  assert.throws(() => act(one, { type: 'startGame' }), /two tables/);
  const two = join(one, 2).state;
  const running = act(two, { type: 'startGame' });
  assert.deepEqual(running.teams.map(t => t.id), [1, 2]);
  assert.throws(() => join(running, 3), /not active/);
  assert.equal(join(running, 1).state.teams.length, 2);
  assert.throws(() => act(running, { type: 'setNumTeams', count: 8 }), /Reset/);
});
test('every round has hunters, even if the host requests too many imposters', () => {
  let state = initial(2); state.roundPlans[0].numImposters = 15;
  state = join(join(state, 1).state, 2).state;
  const game = act(state, { type: 'startGame' });
  assert.equal(game.teams.filter(t => t.isImposter).length, 1);
  assert.equal(game.teams.filter(t => !t.isImposter).length, 1);
});
test('clues validate ownership, phase, word count, round and collection', () => {
  const { state, actors } = started();
  const action = { type: 'submitAnswer' as const, teamNumber: 1, roundNumber: 1, collectionNumber: 1, answer: 'small intelligent chip' };
  const saved = act(state, action, actors[0]);
  assert.equal(saved.submissions[0].answer, 'SMALL INTELLIGENT CHIP');
  assert.equal(act(saved, { ...action, answer: 'one' }, actors[0]).submissions.length, 1);
  assert.throws(() => act(state, action, actors[1]), /join your table/);
  assert.throws(() => act(state, { ...action, answer: 'one two three four' }, actors[0]), /1 to 3/);
  assert.throws(() => act(state, { ...action, roundNumber: 2 }, actors[0]), /round has ended/);
  assert.throws(() => act(state, { ...action, collectionNumber: 2 }, actors[0]), /collection has ended/);
  assert.throws(() => act(act(state, { type: 'openVotingPhase', roundNumber: 1 }), action, actors[0]), /phase/);
  assert.equal(actionSchema.safeParse({ ...action, answer: '' }).success, false);
});
test('changing collections clears completion flags and preserves clues across rounds', () => {
  const { state, actors } = started();
  const clue = act(state, { type: 'submitAnswer', teamNumber: 1, roundNumber: 1, collectionNumber: 1, answer: 'chip' }, actors[0]);
  const next = act(clue, { type: 'advanceToNextCollection', roundNumber: 1, collectionNumber: 1 });
  assert.equal(next.teams[0].hasSubmittedWord, false); assert.equal(next.submissions.length, 1);
  const previous = act(next, { type: 'setCurrentCollection', roundNumber: 1, collectionNumber: 2, nextCollection: 1 });
  assert.equal(previous.teams[0].submittedWord, 'CHIP');
  const voting = act(previous, { type: 'openVotingPhase', roundNumber: 1 });
  const nextRound = act(act(voting, { type: 'revealRoundResults', roundNumber: 1 }), { type: 'advanceToNextRound', roundNumber: 1 });
  assert.equal(nextRound.currentRound, 2); assert.equal(nextRound.submissions.length, 1);
});
test('votes are one per table, cannot target self, and cannot change after reveal', () => {
  const { state, actors } = started();
  const vote = { type: 'castVote' as const, roundNumber: 1, voterTeamId: 1, targetTeamId: 2 };
  assert.throws(() => act(state, vote, actors[0]), /phase/);
  const voting = act(state, { type: 'openVotingPhase', roundNumber: 1 });
  assert.throws(() => act(voting, { ...vote, targetTeamId: 1 }, actors[0]), /own table/);
  const voted = act(voting, vote, actors[0]);
  assert.throws(() => act(voted, { ...vote, targetTeamId: 3 }, actors[0]), /already voted/);
  assert.throws(() => act(act(voted, { type: 'revealRoundResults', roundNumber: 1 }), vote, actors[1]), /join your table/);
});
test('scoring preserves the original rules and awards the first correct hunter once', () => {
  const { state, actors } = started();
  const imposter = state.teams.find(t => t.isImposter)!;
  const hunters = state.teams.filter(t => !t.isImposter);
  let voting = act(state, { type: 'openVotingPhase', roundNumber: 1 });
  for (const hunter of hunters) voting = act(voting, { type: 'castVote', roundNumber: 1, voterTeamId: hunter.id, targetTeamId: imposter.id }, actors.find(a => a.teamNumber === hunter.id)!);
  const revealed = act(voting, { type: 'revealRoundResults', roundNumber: 1 });
  assert.equal(revealed.teams.find(t => t.id === hunters[0].id)!.score, 2);
  assert.equal(revealed.teams.find(t => t.id === hunters[1].id)!.score, 1);
  assert.equal(revealed.teams.find(t => t.id === imposter.id)!.score, 0);
  assert.deepEqual(revealed.rounds[0].winningTeamIds, [hunters[0].id]);
  assert.deepEqual(act(revealed, { type: 'revealRoundResults', roundNumber: 1 }).teams, revealed.teams);
  const survived = act(act(state, { type: 'openVotingPhase', roundNumber: 1 }), { type: 'revealRoundResults', roundNumber: 1 });
  assert.equal(survived.teams.find(t => t.id === imposter.id)!.score, 3);
});
test('timers depend on a deadline, survive reloads, and pause/resume accurately', () => {
  const { state } = started(); const scope = { roundNumber: 1, collectionNumber: 1 };
  const running = act(state, { type: 'startTimer', ...scope }, host, 100000);
  const reloaded = JSON.parse(JSON.stringify(running));
  assert.equal(projectTimer(reloaded, 115000).timerRemaining, 45);
  const paused = act(running, { type: 'pauseTimer', ...scope }, host, 115000);
  assert.equal(paused.timerRemaining, 45); assert.equal(paused.timerEndsAt, null);
  const resumed = act(paused, { type: 'startTimer', ...scope }, host, 200000);
  assert.equal(resumed.timerEndsAt, 245000);
  assert.equal(projectTimer(resumed, 300000).timerFinished, true);
  assert.equal(projectTimer(resumed, 300000).timerRemaining, 0);
});
test('participants and projector receive no host login, team codes, future words or other roles', () => {
  const { state, actors } = started();
  const imposter = state.teams.find(t => t.isImposter)!;
  const actor = actors.find(a => a.teamNumber === imposter.id)!;
  const view = projectGameState(state, actor);
  assert.equal(view.admin, null); assert.equal(view.isAdminLoggedIn, false);
  assert.equal(JSON.stringify(view).includes(state.roundPlans[0].word), false);
  assert.equal(JSON.stringify(view).includes(state.roundPlans[1].word), false);
  assert.equal(view.teams.find(t => t.id === imposter.id)!.isImposter, true);
  assert.equal(view.teams.find(t => t.id === imposter.id)!.hint, state.roundPlans[0].hint);
  assert.equal(view.generatedTeams.every(t => !t.teamCode), true);
  assert.equal(projectGameState(state, { role: 'public' }).teams.every(t => !t.word && !t.hint && !t.isImposter), true);
  assert.equal(projectGameState(state, host).isAdminLoggedIn, true);
});
test('reset invalidates old sessions while preserving setup; final round cannot be exceeded', () => {
  const { state, actors } = started();
  const reset = act(state, { type: 'resetGame' });
  assert.notEqual(reset.gameId, state.gameId); assert.deepEqual(reset.generatedTeams, state.generatedTeams);
  assert.equal(reset.participants.length, 0); assert.equal(reset.currentRound, 0);
  assert.throws(() => act(reset, { type: 'submitAnswer', roundNumber: 1, collectionNumber: 1, teamNumber: 1, answer: 'chip' }, actors[0]), /round has ended/);
  const final = { ...act(act(state, { type: 'openVotingPhase', roundNumber: 1 }), { type: 'revealRoundResults', roundNumber: 1 }), totalRounds: 1 };
  assert.throws(() => act(final, { type: 'advanceToNextRound', roundNumber: 1 }), /final round/);
  const finished = act(final, { type: 'finishGame', roundNumber: 1 });
  assert.throws(() => act(finished, { type: 'setNumTeams', count: 5 }), /Reset/);
});
test('score visibility also hides round award metadata from participant responses', () => {
  const { state, actors } = started();
  const revealed = act(act(state, { type: 'openVotingPhase', roundNumber: 1 }), { type: 'revealRoundResults', roundNumber: 1 });
  revealed.access.participantCanSeeScores = false;
  const hidden = projectGameState(revealed, actors[0]);
  assert.equal(hidden.teams.every(t => t.score === 0), true);
  assert.equal(hidden.rounds[0].roundScoresAwarded, undefined);
  assert.equal(hidden.rounds[0].highestScoreAfterRound, undefined);
  assert.notEqual(projectGameState(revealed, host).rounds[0].roundScoresAwarded, undefined);
});
test('voting progress is public while choices stay private until the reveal', () => {
  const { state, actors } = started();
  const voting = act(act(state, { type: 'openVotingPhase', roundNumber: 1 }), { type: 'castVote', roundNumber: 1, voterTeamId: 1, targetTeamId: 2 }, actors[0]);
  const display = projectGameState(voting, { role: 'public' });
  assert.equal(display.teams[0].hasVoted, true);
  assert.equal(display.teams[0].votedFor, null);
  assert.deepEqual(display.rounds[0].votes, {});
  assert.equal(projectGameState(voting, actors[0]).teams[0].votedFor, 2);
  assert.equal(projectGameState(voting, actors[1]).teams[0].votedFor, null);
  const revealed = projectGameState(act(voting, { type: 'revealRoundResults', roundNumber: 1 }), { role: 'public' });
  assert.equal(revealed.teams[0].votedFor, 2);
  assert.equal(revealed.rounds[0].votes[1], 2);
});
test('the host cannot begin a game with incomplete future rounds', () => {
  let state = join(join(initial(), 1).state, 2).state;
  state.roundPlans[1].word = '   ';
  assert.throws(() => act(state, { type: 'startGame' }), /every planned round/);
  state = { ...state, roundPlans: state.roundPlans.map((plan, i) => i === 1 ? { ...plan, word: 'COMPLETE', hint: '' } : plan) };
  assert.throws(() => act(state, { type: 'startGame' }), /every planned round/);
});
test('starting an already-running timer preserves its original deadline', () => {
  const { state } = started();
  const action = { type: 'startTimer' as const, roundNumber: 1, collectionNumber: 1 };
  const running = act(state, action, host, 100000);
  const repeated = act(running, action, host, 102500);
  assert.equal(repeated.timerEndsAt, running.timerEndsAt);
  assert.equal(repeated.timerRemaining, 58);
});
test('role assignment and scoring invariants hold for every supported table count', () => {
  for (let count = 2; count <= 20; count++) {
    for (const requested of new Set([1, 3, 15])) {
      let setup = initial(count);
      setup.roundPlans[0].numImposters = requested;
      const actors = [];
      for (let team = 1; team <= count; team++) { const result = join(setup, team); setup = result.state; actors.push(result.actor); }
      const game = act(setup, { type: 'startGame' });
      const imposters = game.teams.filter(team => team.isImposter);
      const hunters = game.teams.filter(team => !team.isImposter);
      assert.equal(imposters.length, Math.min(requested, count - 1));
      assert.ok(hunters.length >= 1);
      imposters.forEach(team => { assert.equal(team.word, ''); assert.equal(team.hint, game.roundPlans[0].hint); });
      hunters.forEach(team => { assert.equal(team.word, game.roundPlans[0].word); assert.equal(team.hint, ''); });
      let voting = act(game, { type: 'openVotingPhase', roundNumber: 1 });
      for (const hunter of hunters) voting = act(voting, { type: 'castVote', roundNumber: 1, voterTeamId: hunter.id, targetTeamId: imposters[0].id }, actors.find(actor => actor.teamNumber === hunter.id)!);
      const revealed = act(voting, { type: 'revealRoundResults', roundNumber: 1 });
      assert.equal(revealed.rounds[0].winner, 'hunters');
      assert.equal(revealed.rounds[0].firstCorrectTeamId, hunters[0].id);
      assert.deepEqual(revealed.rounds[0].winningTeamIds, [hunters[0].id]);
      assert.equal(revealed.teams.reduce((sum, team) => sum + team.score, 0), hunters.length + 1);
      assert.equal(revealed.teams.find(team => team.id === hunters[0].id)!.score, 2);
      assert.equal(revealed.teams.filter(team => team.isImposter).every(team => team.score === 0), true);
      const next = act(revealed, { type: 'advanceToNextRound', roundNumber: 1 });
      assert.equal(next.currentRound, 2); assert.equal(next.participants.length, count);
      assert.deepEqual(next.teams.map(team => team.score), revealed.teams.map(team => team.score));
      assert.equal(next.teams.every(team => team.votedFor === null && !team.hasSubmittedWord), true);
    }
  }
});
test('an imposter voting for another imposter does not count as a correct hunter', () => {
  let setup = initial(4); setup.roundPlans[0].numImposters = 2;
  const actors = [];
  for (let team = 1; team <= 4; team++) { const result = join(setup, team); setup = result.state; actors.push(result.actor); }
  const game = act(setup, { type: 'startGame' });
  const imposters = game.teams.filter(team => team.isImposter);
  const voting = act(act(game, { type: 'openVotingPhase', roundNumber: 1 }), { type: 'castVote', roundNumber: 1,
    voterTeamId: imposters[0].id, targetTeamId: imposters[1].id }, actors.find(actor => actor.teamNumber === imposters[0].id)!);
  const revealed = act(voting, { type: 'revealRoundResults', roundNumber: 1 });
  assert.equal(revealed.rounds[0].winner, 'imposters');
  assert.equal(revealed.rounds[0].firstCorrectTeamId, null);
  assert.equal(revealed.teams.reduce((sum, team) => sum + team.score, 0), 6);
});
test('only the earliest correct hunter wins, even when an earlier table voted incorrectly', () => {
  const { state, actors } = started(4);
  const imposter = state.teams.find(team => team.isImposter)!;
  const hunters = state.teams.filter(team => !team.isImposter);
  let voting = act(state, { type: 'openVotingPhase', roundNumber: 1 });
  voting = act(voting, { type: 'castVote', roundNumber: 1, voterTeamId: hunters[0].id, targetTeamId: hunters[1].id }, actors.find(actor => actor.teamNumber === hunters[0].id)!);
  for (const hunter of hunters.slice(1)) voting = act(voting, { type: 'castVote', roundNumber: 1, voterTeamId: hunter.id, targetTeamId: imposter.id }, actors.find(actor => actor.teamNumber === hunter.id)!);
  const result = act(voting, { type: 'revealRoundResults', roundNumber: 1 });
  assert.deepEqual(result.rounds[0].winningTeamIds, [hunters[1].id]);
  assert.equal(result.rounds[0].firstCorrectTeamId, hunters[1].id);
  assert.equal(result.teams.find(team => team.id === hunters[0].id)!.score, 0);
  assert.equal(result.teams.find(team => team.id === hunters[1].id)!.score, 2);
  assert.equal(result.teams.find(team => team.id === hunters[2].id)!.score, 1);
});
