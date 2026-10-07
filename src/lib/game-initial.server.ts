import { EMPTY_GAME_STATE, buildTeamsFromGenerated, generateDefaultTeams, type GameState, type RoundPlanItem } from './game-model';

export const DEFAULT_ROUND_PLANS: RoundPlanItem[] = [
  { roundNumber: 1, word: 'MICROCONTROLLER', hint: 'It controls small things intelligently', numImposters: 1 },
  { roundNumber: 2, word: 'OSCILLOSCOPE', hint: 'It draws waves on a screen', numImposters: 1 },
  { roundNumber: 3, word: 'CAPACITOR', hint: 'It stores energy temporarily', numImposters: 1 },
  { roundNumber: 4, word: 'TRANSISTOR', hint: 'It amplifies or switches signals', numImposters: 1 },
  { roundNumber: 5, word: 'ALGORITHM', hint: 'A set of steps to solve a problem', numImposters: 1 },
];

export function createInitialState(gameId: string, teams = generateDefaultTeams(4)): GameState {
  return {
    ...EMPTY_GAME_STATE, gameId, numTeams: teams.length, totalRounds: 3, generatedTeams: teams,
    teams: buildTeamsFromGenerated(teams), roundPlans: DEFAULT_ROUND_PLANS.slice(0, 3).map(plan => ({ ...plan })),
    access: { ...EMPTY_GAME_STATE.access }, participants: [], submissions: [], rounds: [], qualifiedTeamIds: [],
  };
}
