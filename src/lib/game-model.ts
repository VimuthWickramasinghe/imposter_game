export type GamePhase =
  | 'setup'
  | 'round-start'
  | 'discussion'
  | 'voting'
  | 'reveal'
  | 'finished';

export interface AdminUser {
  username: string;
  createdAt: number;
}

export interface Participant {
  id: string;
  teamNumber: number;
  playerName: string;
  joinedAt: number;
}

export interface GeneratedTeam {
  teamNumber: number;
  teamCode: string;
  teamName: string;
  pairedWithTeam?: number;
}

export interface RoundPlanItem {
  roundNumber: number;
  word: string;
  hint: string;
  numImposters: number;
}

export interface TeamSubmission {
  teamNumber: number;
  roundNumber: number;
  collectionNumber: number; // 1, 2, or 3
  answer: string;
  submittedAt: number;
  timeFormatted: string;
}

export interface TeamPosition {
  id: number;
  cx: number;
  cy: number;
  label: string;
  chairs: number;
  shape: 'round' | 'rectangle';
  groupId: number | null;
}

export interface Team {
  id: number;
  name: string;
  tableNumber: number;
  score: number;
  isImposter: boolean;
  word: string;
  hint: string;
  votedFor: number | null;
  hasVoted?: boolean; // Public displays can show progress without exposing vote targets.
  hasSubmittedWord: boolean;
  submittedWord: string;
}

export interface Round {
  number: number;
  word: string;
  hint: string;
  imposterTeamId: number;
  imposterTeamIds: number[];
  votes: Record<number, number>;
  voteOrder: number[];
  firstCorrectTeamId: number | null;
  winner: 'hunters' | 'imposters' | null;
  winningTeamIds?: number[];
  highestScoreAfterRound?: number;
  topTeamIdsAfterRound?: number[];
  roundScoresAwarded?: Record<number, number>;
  isRevealed?: boolean;
  startTime: number;
  endTime: number | null;
}

export interface AccessSettings {
  mapVisibleToParticipants: boolean;
  participantCanSeeScores: boolean;
}

export const MAX_ROUNDS = 10;

const CAPITAL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generate4LetterCode(): string {
  let res = '';
  for (let i = 0; i < 4; i++) {
    res += CAPITAL_LETTERS[Math.floor(Math.random() * CAPITAL_LETTERS.length)];
  }
  return res;
}

export function generateDefaultTeams(count: number): GeneratedTeam[] {
  const used = new Set<string>();
  return Array.from({ length: count }, (_, i) => {
    const teamNum = i + 1;
    let code = generate4LetterCode();
    while (used.has(code)) code = generate4LetterCode();
    used.add(code);
    return {
      teamNumber: teamNum,
      teamCode: code,
      teamName: `Team ${teamNum}`,
    };
  });
}

export interface GameState {
  gameId: string;
  timerEndsAt: number | null;
  admin: AdminUser | null;
  isAdminLoggedIn: boolean;
  gameCode: string;
  isGameRunning: boolean;
  phase: GamePhase;
  numTeams: number;
  currentRound: number;
  currentCollection: number; // 1, 2, or 3
  totalRounds: number;
  generatedTeams: GeneratedTeam[];
  roundPlans: RoundPlanItem[];
  teams: Team[];
  qualifiedTeamIds?: number[];
  participants: Participant[];
  submissions: TeamSubmission[];
  rounds: Round[];
  timerDuration: number;
  timerRemaining: number;
  timerIsRunning: boolean;
  timerFinished: boolean;
  access: AccessSettings;
}

export function buildTeamsFromGenerated(gen: GeneratedTeam[]): Team[] {
  return gen.map((g) => ({
    id: g.teamNumber,
    name: g.teamName,
    tableNumber: g.teamNumber,
    score: 0,
    isImposter: false,
    word: '',
    hint: '',
    votedFor: null,
    hasSubmittedWord: false,
    submittedWord: '',
  }));
}

export const EMPTY_GAME_STATE: GameState = {
  gameId: '', admin: null, isAdminLoggedIn: false, gameCode: 'IEEE', isGameRunning: false,
  phase: 'setup', numTeams: 0, currentRound: 0, currentCollection: 1, totalRounds: 0,
  generatedTeams: [], roundPlans: [], teams: [], qualifiedTeamIds: [], participants: [], submissions: [], rounds: [],
  timerDuration: 60, timerRemaining: 60, timerIsRunning: false, timerFinished: false, timerEndsAt: null,
  access: { mapVisibleToParticipants: true, participantCanSeeScores: true },
};
