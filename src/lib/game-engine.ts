import { DEFAULT_ROUND_PLANS } from './game-initial.server';
import { randomUUID, randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  buildTeamsFromGenerated, MAX_ROUNDS,
  type GameState, type GeneratedTeam, type Round, type RoundPlanItem, type Team,
} from './game-model';

const teamNumber = z.number().int().min(1).max(16);
const roundNumber = z.number().int().min(1).max(MAX_ROUNDS);
const collectionNumber = z.number().int().min(1).max(3);
const scope = { roundNumber, collectionNumber };
const generatedTeam = z.object({
  teamNumber, teamCode: z.string().regex(/^[A-Z]{4}$/), teamName: z.string().trim().min(1).max(100),
  pairedWithTeam: teamNumber.optional(),
});
const roundPlan = z.object({
  roundNumber, word: z.string().trim().min(1).max(100), hint: z.string().trim().min(1).max(500),
  numImposters: z.number().int().min(1).max(15),
});
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), teamNumber, code: z.string().regex(/^[A-Z]{4}$/), deviceId: z.uuid().transform(id => id.toLowerCase()), playerName: z.string().trim().max(80).optional() }),
  z.object({ type: z.literal('submitAnswer'), ...scope, teamNumber, answer: z.string().trim().min(1).max(150) }),
  z.object({ type: z.literal('castVote'), roundNumber, voterTeamId: teamNumber, targetTeamId: teamNumber }),
  z.object({ type: z.literal('setNumTeams'), count: z.number().int().min(2).max(16) }),
  z.object({ type: z.literal('updateTeamCode'), teamNumber, code: z.string().regex(/^[A-Z]{0,4}$/) }),
  z.object({ type: z.literal('regenerateAllCodes') }),
  z.object({ type: z.literal('setGeneratedTeams'), teams: z.array(generatedTeam).min(2).max(16) }),
  z.object({ type: z.literal('setNumRounds'), count: z.number().int().min(1).max(MAX_ROUNDS) }),
  z.object({ type: z.literal('updateRoundPlanItem'), index: z.number().int().min(0).max(MAX_ROUNDS - 1), update: z.object({ word: z.string().max(100).optional(), hint: z.string().max(500).optional(), numImposters: z.number().int().min(1).max(15).optional() }) }),
  z.object({ type: z.literal('setRoundPlans'), plans: z.array(roundPlan).min(1).max(MAX_ROUNDS) }),
  z.object({ type: z.literal('removeParticipant'), participantId: z.string().min(1).max(100) }),
  z.object({ type: z.literal('simulateParticipantJoin'), teamNumber }),
  z.object({ type: z.literal('clearParticipants') }),
  z.object({ type: z.literal('startGame') }),
  z.object({ type: z.literal('startTimer'), ...scope }),
  z.object({ type: z.literal('pauseTimer'), ...scope }),
  z.object({ type: z.literal('resetTimer'), ...scope, seconds: z.number().int().min(1).max(3600).optional() }),
  z.object({ type: z.literal('openVotingPhase'), roundNumber }),
  z.object({ type: z.literal('setCurrentCollection'), ...scope, nextCollection: collectionNumber }),
  z.object({ type: z.literal('advanceToNextCollection'), ...scope }),
  z.object({ type: z.literal('advanceToNextRound'), roundNumber }),
  z.object({ type: z.literal('revealRoundResults'), roundNumber }),
  z.object({ type: z.literal('finishGame'), roundNumber }),
  z.object({ type: z.literal('resetGame') }),
]);
export type GameAction = z.infer<typeof actionSchema>;
export type Actor = { role: 'admin'; username: string } | { role: 'player'; id: string; teamNumber: number; gameId: string } | { role: 'public' };
export class GameError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function requireSetup(state: GameState) {
  if (state.phase !== 'setup' || state.currentRound > 0) throw new GameError('Reset the game before changing setup.', 409);
}
function requirePhase(state: GameState, phases: GameState['phase'][]) {
  if (!phases.includes(state.phase)) throw new GameError('The host has changed the game phase. Please try again.', 409);
}
function requireTeam(state: GameState, id: number) {
  const team = state.teams.find(t => t.id === id);
  if (!team) throw new GameError('This table is not active in the game.', 403);
  return team;
}
function requirePlayer(state: GameState, actor: Actor, id: number) {
  if (actor.role !== 'player' || actor.gameId !== state.gameId || actor.teamNumber !== id ||
      !state.participants.some(p => p.id === actor.id && p.teamNumber === id)) {
    throw new GameError('Please join your table again.', 401);
  }
  return requireTeam(state, id);
}

function generateCode(existing: Set<string>): string {
  let code: string;
  do { code = Array.from({ length: 4 }, () => String.fromCharCode(65 + randomInt(26))).join(''); } while (existing.has(code));
  existing.add(code);
  return code;
}
function generateTeams(count: number, existing: GeneratedTeam[] = []): GeneratedTeam[] {
  const codes = new Set(existing.map(t => t.teamCode));
  return Array.from({ length: count }, (_, i) => existing[i] ?? {
    teamNumber: i + 1, teamCode: generateCode(codes), teamName: `Team ${i + 1}`,
  });
}

export function projectTimer(state: GameState, now = Date.now()): GameState {
  if (!state.timerIsRunning || state.timerEndsAt === null) return state;
  const remaining = Math.max(0, Math.ceil((state.timerEndsAt - now) / 1000));
  return { ...state, timerRemaining: remaining, timerIsRunning: remaining > 0, timerFinished: remaining === 0 };
}
function stopTimer(state: GameState): GameState {
  return { ...state, timerIsRunning: false, timerEndsAt: null };
}
function resetTimer(state: GameState): GameState {
  return { ...stopTimer(state), timerRemaining: state.timerDuration, timerFinished: false };
}
function assignRound(state: GameState, number: number, teams: Team[], now: number): GameState {
  const plan = state.roundPlans[number - 1];
  if (!plan?.word.trim() || !plan?.hint.trim()) throw new GameError('Enter a word and hint for each round before starting.');
  const ids = teams.map(t => t.id);
  // Fisher-Yates avoids the unbounded random-selection loop in the original store.
  for (let i = ids.length - 1; i > 0; i--) { const j = randomInt(i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const imposterIds = ids.slice(0, Math.min(Math.max(1, plan.numImposters), teams.length - 1));
  const assigned = teams.map(t => ({
    ...t, isImposter: imposterIds.includes(t.id), word: imposterIds.includes(t.id) ? '' : plan.word,
    hint: imposterIds.includes(t.id) ? plan.hint : '', votedFor: null, hasSubmittedWord: false, submittedWord: '',
  }));
  const round: Round = {
    number, word: plan.word, hint: plan.hint, imposterTeamId: imposterIds[0], imposterTeamIds: imposterIds,
    votes: {}, voteOrder: [], firstCorrectTeamId: null, winner: null, startTime: now, endTime: null,
  };
  return resetTimer({ ...state, isGameRunning: true, phase: 'discussion', currentRound: number, currentCollection: 1,
    teams: assigned, rounds: [...state.rounds, round] });
}

export function resolveRound(state: GameState, now = Date.now()): GameState {
  const current = state.rounds[state.currentRound - 1];
  if (!current || current.isRevealed) return state;
  const hunterIds = state.teams.filter(t => !t.isImposter).map(t => t.id);
  const correctHunters = current.voteOrder.filter(id => hunterIds.includes(id) && current.imposterTeamIds.includes(current.votes[id]));
  const huntersWon = correctHunters.length > 0;
  const awards: Record<number, number> = {};
  const winningIds = huntersWon ? [correctHunters[0]] : current.imposterTeamIds;
  const scoringIds = huntersWon ? correctHunters : current.imposterTeamIds;
  scoringIds.forEach(id => { awards[id] = huntersWon ? 1 : 3; });
  if (huntersWon) awards[correctHunters[0]] += 1;
  const teams = state.teams.map(t => ({ ...t, score: t.score + (awards[t.id] ?? 0) }));
  const highest = Math.max(0, ...teams.map(t => t.score));
  const round: Round = { ...current, winner: huntersWon ? 'hunters' : 'imposters', winningTeamIds: winningIds,
    roundScoresAwarded: awards, firstCorrectTeamId: correctHunters[0] ?? null, highestScoreAfterRound: highest,
    topTeamIdsAfterRound: teams.filter(t => highest > 0 && t.score === highest).map(t => t.id), isRevealed: true, endTime: now };
  return { ...state, teams, rounds: state.rounds.map(r => r.number === round.number ? round : r) };
}

export function applyGameAction(original: GameState, action: GameAction, actor: Actor, now = Date.now()): GameState {
  const state = projectTimer(original, now);
  if (!['join', 'submitAnswer', 'castVote'].includes(action.type) && actor.role !== 'admin') throw new GameError('Host sign-in required.', 403);
  if ('roundNumber' in action && action.roundNumber !== state.currentRound) throw new GameError('This round has ended. Please refresh.', 409);
  if ('collectionNumber' in action && action.collectionNumber !== state.currentCollection) throw new GameError('This clue collection has ended. Please refresh.', 409);
  switch (action.type) {
    case 'join': {
      const team = state.generatedTeams.find(t => t.teamNumber === action.teamNumber);
      if (!team || team.teamCode !== action.code) throw new GameError('Invalid table number or code.', 403);
      if (state.currentRound > 0) requireTeam(state, action.teamNumber);
      const existing = state.participants.find(p => p.id === action.deviceId);
      if (existing) {
        if (existing.teamNumber === action.teamNumber) return state;
        if (state.phase !== 'setup') throw new GameError('You cannot switch tables during a game.', 409);
      }
      const participants = state.participants.filter(p => p.id !== action.deviceId);
      if (participants.length >= 200) throw new GameError('The room is full.', 409);
      return { ...state, participants: [...participants, { id: action.deviceId, teamNumber: action.teamNumber,
        playerName: action.playerName || `Player ${participants.filter(p => p.teamNumber === action.teamNumber).length + 1}`, joinedAt: now }] };
    }
    case 'submitAnswer': {
      requirePlayer(state, actor, action.teamNumber);
      requirePhase(state, ['discussion']);
      const answer = action.answer.trim().toUpperCase();
      if (answer.split(/\s+/).length > 3) throw new GameError('Clues must contain 1 to 3 words.');
      const submission = { teamNumber: action.teamNumber, roundNumber: state.currentRound,
        collectionNumber: state.currentCollection, answer, submittedAt: now,
        timeFormatted: new Date(now).toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo' }) };
      return { ...state, submissions: [...state.submissions.filter(s => !(s.teamNumber === action.teamNumber &&
        s.roundNumber === state.currentRound && s.collectionNumber === state.currentCollection)), submission],
        teams: state.teams.map(t => t.id === action.teamNumber ? { ...t, hasSubmittedWord: true, submittedWord: answer } : t) };
    }
    case 'castVote': {
      const voter = requirePlayer(state, actor, action.voterTeamId);
      requirePhase(state, ['voting']);
      requireTeam(state, action.targetTeamId);
      if (action.voterTeamId === action.targetTeamId) throw new GameError('You cannot vote for your own table.');
      if (voter.votedFor !== null) throw new GameError('Your table has already voted.', 409);
      const current = state.rounds[state.currentRound - 1];
      const votes = { ...current.votes, [voter.id]: action.targetTeamId };
      const voteOrder = [...current.voteOrder, voter.id];
      const firstCorrectTeamId = voteOrder.find(id => !current.imposterTeamIds.includes(id) && current.imposterTeamIds.includes(votes[id])) ?? null;
      return { ...state, rounds: state.rounds.map(r => r.number === current.number ? { ...r, votes, voteOrder, firstCorrectTeamId } : r),
        teams: state.teams.map(t => t.id === voter.id ? { ...t, votedFor: action.targetTeamId } : t) };
    }
    case 'setNumTeams': {
      requireSetup(state);
      const teams = generateTeams(action.count, state.generatedTeams);
      return { ...state, numTeams: teams.length, generatedTeams: teams, teams: buildTeamsFromGenerated(teams),
        participants: state.participants.filter(p => teams.some(t => t.teamNumber === p.teamNumber)) };
    }
    case 'updateTeamCode': {
      requireSetup(state);
      if (!state.generatedTeams.some(t => t.teamNumber === action.teamNumber)) throw new GameError('Unknown table.');
      if (action.code.length === 4 && state.generatedTeams.some(t => t.teamNumber !== action.teamNumber && t.teamCode === action.code)) throw new GameError('Each table needs a different code.');
      return { ...state, generatedTeams: state.generatedTeams.map(t => t.teamNumber === action.teamNumber ? { ...t, teamCode: action.code } : t) };
    }
    case 'regenerateAllCodes': {
      requireSetup(state); const codes = new Set<string>();
      return { ...state, generatedTeams: state.generatedTeams.map(t => ({ ...t, teamCode: generateCode(codes) })) };
    }
    case 'setGeneratedTeams': {
      requireSetup(state);
      if (new Set(action.teams.map(t => t.teamNumber)).size !== action.teams.length || new Set(action.teams.map(t => t.teamCode)).size !== action.teams.length) throw new GameError('Table numbers and codes must be unique.');
      return { ...state, numTeams: action.teams.length, generatedTeams: action.teams, teams: buildTeamsFromGenerated(action.teams),
        participants: state.participants.filter(p => action.teams.some(t => t.teamNumber === p.teamNumber)) };
    }
    case 'setNumRounds': {
      requireSetup(state);
      const plans: RoundPlanItem[] = Array.from({ length: action.count }, (_, i) => state.roundPlans[i] ?? DEFAULT_ROUND_PLANS[i] ??
        { roundNumber: i + 1, word: `WORD_${i + 1}`, hint: `Hint for round ${i + 1}`, numImposters: 1 });
      return { ...state, totalRounds: plans.length, roundPlans: plans };
    }
    case 'updateRoundPlanItem': {
      requireSetup(state);
      if (!state.roundPlans[action.index]) throw new GameError('Unknown round.');
      return { ...state, roundPlans: state.roundPlans.map((r, i) => i === action.index ? { ...r, ...action.update } : r) };
    }
    case 'setRoundPlans': requireSetup(state); return { ...state, totalRounds: action.plans.length, roundPlans: action.plans.map((p, i) => ({ ...p, roundNumber: i + 1 })) };
    case 'removeParticipant': requireSetup(state); return { ...state, participants: state.participants.filter(p => p.id !== action.participantId) };
    case 'simulateParticipantJoin': {
      requireSetup(state); requireTeam(state, action.teamNumber);
      return { ...state, participants: [...state.participants, { id: randomUUID(), teamNumber: action.teamNumber, playerName: 'Simulated player', joinedAt: now }] };
    }
    case 'clearParticipants': requireSetup(state); return { ...state, participants: [] };
    case 'startGame': {
      requireSetup(state);
      if (state.generatedTeams.some(t => !/^[A-Z]{4}$/.test(t.teamCode))) throw new GameError('All tables need a complete 4-letter code.');
      if (state.roundPlans.length !== state.totalRounds || state.roundPlans.some(plan => !plan.word.trim() || !plan.hint.trim())) {
        throw new GameError('Enter a word and hint for every planned round before starting.');
      }
      const active = new Set(state.participants.map(p => p.teamNumber));
      const teams = buildTeamsFromGenerated(state.generatedTeams.filter(t => active.has(t.teamNumber)));
      if (teams.length < 2) throw new GameError('At least two tables must check in before starting.');
      return assignRound({ ...state, rounds: [], submissions: [], qualifiedTeamIds: teams.map(t => t.id) }, 1, teams, now);
    }
    case 'startTimer': {
      requirePhase(state, ['discussion', 'voting']);
      if (state.timerIsRunning) return state;
      return { ...state, timerIsRunning: true, timerFinished: false,
        timerRemaining: state.timerRemaining || state.timerDuration, timerEndsAt: now + (state.timerRemaining || state.timerDuration) * 1000 };
    }
    case 'pauseTimer': requirePhase(state, ['discussion', 'voting']); return stopTimer(state);
    case 'resetTimer': requirePhase(state, ['discussion', 'voting']); return { ...resetTimer(state), timerRemaining: action.seconds ?? state.timerDuration };
    case 'openVotingPhase': requirePhase(state, ['discussion']); return { ...stopTimer(state), phase: 'voting' };
    case 'setCurrentCollection': {
      requirePhase(state, ['discussion']);
      return resetTimer({ ...state, currentCollection: action.nextCollection, teams: state.teams.map(t => {
        const sub = state.submissions.find(s => s.teamNumber === t.id && s.roundNumber === state.currentRound && s.collectionNumber === action.nextCollection);
        return { ...t, hasSubmittedWord: !!sub, submittedWord: sub?.answer ?? '' };
      }) });
    }
    case 'advanceToNextCollection': {
      requirePhase(state, ['discussion']);
      if (state.currentCollection >= 3) throw new GameError('All three collections are complete.', 409);
      return resetTimer({ ...state, currentCollection: state.currentCollection + 1, teams: state.teams.map(t => ({ ...t, hasSubmittedWord: false, submittedWord: '' })) });
    }
    case 'revealRoundResults': requirePhase(state, ['voting', 'reveal']); return { ...stopTimer(resolveRound(state, now)), phase: 'reveal' };
    case 'advanceToNextRound': {
      requirePhase(state, ['reveal']);
      if (state.currentRound >= state.totalRounds) throw new GameError('This is the final round. Reveal the winner.', 409);
      const resolved = resolveRound(state, now);
      return assignRound(resolved, state.currentRound + 1, resolved.teams, now);
    }
    case 'finishGame': requirePhase(state, ['voting', 'reveal', 'finished']); return { ...stopTimer(resolveRound(state, now)), phase: 'finished', isGameRunning: false };
    case 'resetGame': return { ...resetTimer(state), gameId: randomUUID(), isGameRunning: false, phase: 'setup', currentRound: 0,
      currentCollection: 1, rounds: [], participants: [], submissions: [], qualifiedTeamIds: [], teams: buildTeamsFromGenerated(state.generatedTeams) };
  }
}

export function projectGameState(state: GameState, actor: Actor, now = Date.now()): GameState {
  const view = projectTimer(state, now);
  if (actor.role === 'admin') return { ...view, admin: { username: actor.username, createdAt: 0 }, isAdminLoggedIn: true };
  const player = actor.role === 'player' && actor.gameId === state.gameId && state.participants.some(p => p.id === actor.id) ? actor : null;
  const revealed = new Set(state.rounds.filter(r => r.isRevealed).map(r => r.number));
  const currentRevealed = revealed.has(state.currentRound);
  return { ...view, admin: null, isAdminLoggedIn: false,
    generatedTeams: state.generatedTeams.map(t => ({ ...t, teamCode: '' })),
    roundPlans: state.roundPlans.map(r => ({ ...r, word: revealed.has(r.roundNumber) ? r.word : '', hint: revealed.has(r.roundNumber) ? r.hint : '' })),
    teams: state.teams.map(t => {
      const ownTeam = player?.teamNumber === t.id;
      const visibleRole = currentRevealed || ownTeam ? t : { ...t, isImposter: false, word: '', hint: '' };
      const team = { ...visibleRole, hasVoted: t.votedFor !== null, votedFor: currentRevealed || ownTeam ? t.votedFor : null };
      return player && !state.access.participantCanSeeScores ? { ...team, score: 0 } : team;
    }),
    rounds: state.rounds.map(r => {
      const round = r.isRevealed ? r : { ...r, word: '', hint: '', votes: {}, imposterTeamId: 0, imposterTeamIds: [], firstCorrectTeamId: null };
      return player && !state.access.participantCanSeeScores ? { ...round, roundScoresAwarded: undefined, highestScoreAfterRound: undefined, topTeamIdsAfterRound: undefined } : round;
    }),
    participants: state.participants.map(p => ({ ...p, id: player?.id === p.id ? p.id : '', playerName: '' })),
  };
}
