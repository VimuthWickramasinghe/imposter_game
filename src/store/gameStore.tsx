"use client";

import React, { useState, useEffect, useRef, type ReactNode } from 'react';
import { GameContext } from './gameContext';
import { supabase, isSupabaseConfigured, loadTeamsFromDatabase } from '@/lib/supabase';

export type GamePhase =
  | 'setup'
  | 'round-start'
  | 'discussion'
  | 'voting'
  | 'reveal'
  | 'finished';

export interface AdminUser {
  username: string;
  password?: string;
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
  startTime: number;
  endTime: number | null;
}

export interface AccessSettings {
  mapVisibleToParticipants: boolean;
  participantCanSeeScores: boolean;
}

export const MAX_ROUNDS = 10;

export const DEFAULT_ROUND_PLANS: RoundPlanItem[] = [
  { roundNumber: 1, word: 'MICROCONTROLLER', hint: 'It controls small things intelligently', numImposters: 1 },
  { roundNumber: 2, word: 'OSCILLOSCOPE', hint: 'It draws waves on a screen', numImposters: 1 },
  { roundNumber: 3, word: 'CAPACITOR', hint: 'It stores energy temporarily', numImposters: 1 },
  { roundNumber: 4, word: 'TRANSISTOR', hint: 'It amplifies or switches signals', numImposters: 1 },
  { roundNumber: 5, word: 'ALGORITHM', hint: 'A set of steps to solve a problem', numImposters: 1 },
];

const CAPITAL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generate4LetterCode(): string {
  let res = '';
  for (let i = 0; i < 4; i++) {
    res += CAPITAL_LETTERS[Math.floor(Math.random() * CAPITAL_LETTERS.length)];
  }
  return res;
}

export function generateDefaultTeams(count: number): GeneratedTeam[] {
  return Array.from({ length: count }, (_, i) => {
    const teamNum = i + 1;
    return {
      teamNumber: teamNum,
      teamCode: generate4LetterCode(),
      teamName: `Team ${teamNum}`,
    };
  });
}

export function playBellSound() {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    const tones = [
      { freq: 880, start: 0, duration: 0.8 },
      { freq: 1174.66, start: 0.15, duration: 1.0 },
    ];

    tones.forEach(({ freq, start, duration }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      gain.gain.setValueAtTime(0.3, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + duration);
    });
  } catch {
    // Audio context may be restricted by autoplay policy
  }
}

export interface GameState {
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
  participants: Participant[];
  submissions: TeamSubmission[];
  rounds: Round[];
  timerDuration: number;
  timerRemaining: number;
  timerIsRunning: boolean;
  timerFinished: boolean;
  access: AccessSettings;
}

function buildTeamsFromGenerated(gen: GeneratedTeam[]): Team[] {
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

const initialTeams = generateDefaultTeams(4);

const defaultState: GameState = {
  admin: null,
  isAdminLoggedIn: false,
  gameCode: 'IEEE',
  isGameRunning: false,
  phase: 'setup',
  numTeams: 4,
  currentRound: 0,
  currentCollection: 1,
  totalRounds: 3,
  generatedTeams: initialTeams,
  roundPlans: DEFAULT_ROUND_PLANS.slice(0, 3),
  teams: buildTeamsFromGenerated(initialTeams),
  participants: [],
  submissions: [],
  rounds: [],
  timerDuration: 60,
  timerRemaining: 60,
  timerIsRunning: false,
  timerFinished: false,
  access: {
    mapVisibleToParticipants: true,
    participantCanSeeScores: true,
  },
};

const STORAGE_KEY = 'imposter_game_state_v2';
const BROADCAST_CHANNEL_NAME = 'imposter_game_sync_v2';

function getInitialState(): GameState {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return {
            ...defaultState,
            ...parsed,
            timerIsRunning: false, // Don't resume timer automatically on page reload
          };
        }
      }
    } catch {
      // ignore parsing error
    }
  }
  return defaultState;
}

export interface GameContextType {
  state: GameState;
  loginAdmin: (username: string, password?: string) => boolean;
  logoutAdmin: () => void;
  // Tab 1: Team Setup
  setNumTeams: (count: number) => void;
  updateTeamCode: (teamNumber: number, newCode: string) => void;
  regenerateAllCodes: () => void;
  setGeneratedTeams: (teams: GeneratedTeam[]) => void;
  // Tab 2: Round Planner
  setNumRounds: (count: number) => void;
  updateRoundPlanItem: (roundIndex: number, update: Partial<RoundPlanItem>) => void;
  setRoundPlans: (plans: RoundPlanItem[]) => void;
  // Tab 3: Lobby & Start
  registerParticipant: (teamNumber: number, code: string, playerName?: string) => boolean;
  removeParticipant: (participantId: string) => void;
  simulateParticipantJoin: (teamNumber: number) => void;
  clearParticipants: () => void;
  startGameWithActiveTeams: () => { success: boolean; message: string };
  // Tab 4: Live Status & Controls
  startTimer: () => void;
  pauseTimer: () => void;
  resetTimer: (seconds?: number) => void;
  openVotingPhase: () => void;
  setCurrentCollection: (collectionNumber: number) => void;
  advanceToNextCollection: () => void;
  submitAnswer: (teamNumber: number, answer: string, collectionNumber?: number) => void;
  castVote: (voterTeamId: number, targetTeamId: number) => void;
  advanceToNextRound: () => void;
  revealWinnerAndFinish: () => void;
  resetGameProgress: () => void;
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, setStateInternal] = useState<GameState>(getInitialState);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const supabaseChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  // Synchronize state changes to localStorage, BroadcastChannel, and Supabase Realtime
  const updateAndBroadcast = (updater: (prev: GameState) => GameState) => {
    setStateInternal((prev) => {
      const next = updater(prev);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          broadcastChannelRef.current?.postMessage({ type: 'STATE_UPDATE', payload: next });

          // Send to Supabase Realtime for cross-device sync (Desktop Host <-> Mobile Participants)
          if (supabaseChannelRef.current) {
            supabaseChannelRef.current.send({
              type: 'broadcast',
              event: 'STATE_UPDATE',
              payload: next,
            });
          }
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  // Cross-tab and cross-device sync setup
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let cleanup = () => {};

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      broadcastChannelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'STATE_UPDATE' && event.data.payload) {
          setStateInternal(event.data.payload);
        }
      };

      cleanup = () => {
        channel.close();
      };
    } else {
      const handleStorage = (e: StorageEvent) => {
        if (e.key === STORAGE_KEY && e.newValue) {
          try {
            const parsed = JSON.parse(e.newValue);
            setStateInternal(parsed);
          } catch {
            // ignore
          }
        }
      };
      window.addEventListener('storage', handleStorage);
      cleanup = () => {
        window.removeEventListener('storage', handleStorage);
      };
    }

    // Supabase Realtime channel for cross-device sync (e.g. mobile phones connecting to host)
    let cleanupSb = () => {};
    if (supabase && isSupabaseConfigured) {
      const sbChannel = supabase.channel('imposter_game_realtime_sync');
      supabaseChannelRef.current = sbChannel;

      sbChannel
        .on('broadcast', { event: 'STATE_UPDATE' }, ({ payload }) => {
          if (payload && typeof payload === 'object') {
            setStateInternal(payload as GameState);
          }
        })
        .subscribe();

      cleanupSb = () => {
        if (supabase) {
          supabase.removeChannel(sbChannel);
        }
        supabaseChannelRef.current = null;
      };

      // Load saved teams from Supabase database if local store is at default state
      loadTeamsFromDatabase().then((res) => {
        if (res.success && res.data.length > 0) {
          setStateInternal((current) => {
            if (!current.isGameRunning && current.currentRound === 0) {
              const loadedTeams = res.data;
              return {
                ...current,
                numTeams: loadedTeams.length,
                generatedTeams: loadedTeams,
                teams: buildTeamsFromGenerated(loadedTeams),
              };
            }
            return current;
          });
        }
      });
    }

    return () => {
      cleanup();
      cleanupSb();
    };
  }, []);

  // Timer countdown ticker
  useEffect(() => {
    if (state.timerIsRunning && state.timerRemaining > 0) {
      timerIntervalRef.current = setInterval(() => {
        updateAndBroadcast((s) => {
          if (!s.timerIsRunning) return s;
          if (s.timerRemaining <= 1) {
            // Timer ran down! Play bell sound!
            playBellSound();
            return {
              ...s,
              timerRemaining: 0,
              timerIsRunning: false,
              timerFinished: true,
            };
          }
          return {
            ...s,
            timerRemaining: s.timerRemaining - 1,
          };
        });
      }, 1000);
    } else {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    }

    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
      }
    };
  }, [state.timerIsRunning, state.timerRemaining]);

  const loginAdmin = (username: string, password = ''): boolean => {
    updateAndBroadcast((s) => ({
      ...s,
      admin: s.admin ?? { username, password, createdAt: Date.now() },
      isAdminLoggedIn: true,
    }));
    return true;
  };

  const logoutAdmin = () => {
    updateAndBroadcast((s) => ({
      ...s,
      isAdminLoggedIn: false,
    }));
  };

  // ─── TAB 1: Team Setup Actions ─────────────────────────────────────────────

  const setNumTeams = (count: number) => {
    const validCount = Math.max(2, Math.min(16, count));
    updateAndBroadcast((s) => {
      const currentGen = s.generatedTeams;
      let newGen: GeneratedTeam[];
      if (validCount > currentGen.length) {
        // Add more teams
        const additional = Array.from({ length: validCount - currentGen.length }, (_, i) => {
          const teamNum = currentGen.length + i + 1;
          return {
            teamNumber: teamNum,
            teamCode: generate4LetterCode(),
            teamName: `Team ${teamNum}`,
          };
        });
        newGen = [...currentGen, ...additional];
      } else {
        // Trim teams
        newGen = currentGen.slice(0, validCount);
      }

      return {
        ...s,
        numTeams: validCount,
        generatedTeams: newGen,
        teams: buildTeamsFromGenerated(newGen),
      };
    });
  };

  const updateTeamCode = (teamNumber: number, newCode: string) => {
    const lettersOnly = newCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    updateAndBroadcast((s) => ({
      ...s,
      generatedTeams: s.generatedTeams.map((t) =>
        t.teamNumber === teamNumber ? { ...t, teamCode: lettersOnly } : t
      ),
    }));
  };

  const regenerateAllCodes = () => {
    updateAndBroadcast((s) => ({
      ...s,
      generatedTeams: s.generatedTeams.map((t) => ({
        ...t,
        teamCode: generate4LetterCode(),
      })),
    }));
  };

  const setGeneratedTeams = (teams: GeneratedTeam[]) => {
    updateAndBroadcast((s) => ({
      ...s,
      numTeams: teams.length,
      generatedTeams: teams,
      teams: buildTeamsFromGenerated(teams),
    }));
  };

  // ─── TAB 2: Round Planner Actions ──────────────────────────────────────────

  const setNumRounds = (count: number) => {
    const validCount = Math.max(1, Math.min(MAX_ROUNDS, count));
    updateAndBroadcast((s) => {
      let plans = [...s.roundPlans];
      if (validCount > plans.length) {
        for (let i = plans.length; i < validCount; i++) {
          const defaultPlan = DEFAULT_ROUND_PLANS[i] ?? {
            roundNumber: i + 1,
            word: `TECHWORD_${i + 1}`,
            hint: `Hint for round ${i + 1}`,
            numImposters: 1,
          };
          plans.push(defaultPlan);
        }
      } else {
        plans = plans.slice(0, validCount);
      }
      return {
        ...s,
        totalRounds: validCount,
        roundPlans: plans,
      };
    });
  };

  const updateRoundPlanItem = (roundIndex: number, update: Partial<RoundPlanItem>) => {
    updateAndBroadcast((s) => {
      const plans = [...s.roundPlans];
      if (plans[roundIndex]) {
        plans[roundIndex] = { ...plans[roundIndex], ...update };
      }
      return {
        ...s,
        roundPlans: plans,
      };
    });
  };

  const setRoundPlans = (plans: RoundPlanItem[]) => {
    updateAndBroadcast((s) => ({
      ...s,
      totalRounds: plans.length,
      roundPlans: plans,
    }));
  };

  // ─── TAB 3: Lobby & Player Monitoring Actions ──────────────────────────────

  const registerParticipant = (teamNumber: number, code: string, playerName?: string): boolean => {
    const targetTeam = state.generatedTeams.find((t) => t.teamNumber === teamNumber);
    // Allow either the team-specific code or master room code
    const isCodeValid =
      (targetTeam && targetTeam.teamCode.toUpperCase() === code.toUpperCase()) ||
      (state.gameCode && state.gameCode.toUpperCase() === code.toUpperCase());

    if (!isCodeValid) return false;

    const count = state.participants.filter((p) => p.teamNumber === teamNumber).length + 1;
    const newParticipant: Participant = {
      id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      teamNumber,
      playerName: playerName || `Player ${count}`,
      joinedAt: Date.now(),
    };

    updateAndBroadcast((s) => ({
      ...s,
      participants: [...s.participants, newParticipant],
    }));
    return true;
  };

  const removeParticipant = (participantId: string) => {
    updateAndBroadcast((s) => ({
      ...s,
      participants: s.participants.filter((p) => p.id !== participantId),
    }));
  };

  const simulateParticipantJoin = (teamNumber: number) => {
    const count = state.participants.filter((p) => p.teamNumber === teamNumber).length + 1;
    const newParticipant: Participant = {
      id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      teamNumber,
      playerName: `Player ${count}`,
      joinedAt: Date.now(),
    };
    updateAndBroadcast((s) => ({
      ...s,
      participants: [...s.participants, newParticipant],
    }));
  };

  const clearParticipants = () => {
    updateAndBroadcast((s) => ({
      ...s,
      participants: [],
    }));
  };

  /**
   * Start game from Tab 3:
   * 1. Eliminates teams where no participants have logged in.
   * 2. Continues with only logged-in teams.
   * 3. Selects random imposter group(s).
   * 4. Locks Tabs 1 to 3!
   */
  const startGameWithActiveTeams = (): { success: boolean; message: string } => {
    const loggedInTeamNumbers = new Set(state.participants.map((p) => p.teamNumber));
    if (loggedInTeamNumbers.size === 0) {
      return {
        success: false,
        message: 'No players have logged in yet! At least one team must have a player before starting.',
      };
    }

    // Keep only teams that have logged in
    const qualifiedGeneratedTeams = state.generatedTeams.filter((t) =>
      loggedInTeamNumbers.has(t.teamNumber)
    );

    const qualifiedTeams: Team[] = qualifiedGeneratedTeams.map((g) => ({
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

    // Round 1 plan
    const plan = state.roundPlans[0] ?? DEFAULT_ROUND_PLANS[0];
    const numImposters = Math.min(plan.numImposters, Math.max(1, qualifiedTeams.length - 1));

    // Randomly select imposter teams
    const teamIndices = [...Array(qualifiedTeams.length).keys()];
    const imposterIndices = new Set<number>();
    while (imposterIndices.size < numImposters && imposterIndices.size < qualifiedTeams.length) {
      const randIdx = teamIndices[Math.floor(Math.random() * teamIndices.length)];
      imposterIndices.add(randIdx);
    }

    const assignedTeams = qualifiedTeams.map((t, idx) => {
      const isImp = imposterIndices.has(idx);
      return {
        ...t,
        isImposter: isImp,
        word: isImp ? '' : plan.word,
        hint: isImp ? plan.hint : '',
      };
    });

    const imposterTeamIds = assignedTeams.filter((t) => t.isImposter).map((t) => t.id);
    const round1: Round = {
      number: 1,
      word: plan.word,
      hint: plan.hint,
      imposterTeamId: imposterTeamIds[0] ?? 0,
      imposterTeamIds,
      votes: {},
      voteOrder: [],
      firstCorrectTeamId: null,
      winner: null,
      startTime: Date.now(),
      endTime: null,
    };

    updateAndBroadcast((s) => ({
      ...s,
      isGameRunning: true, // Locks tabs 1 to 3!
      phase: 'discussion',
      currentRound: 1,
      currentCollection: 1,
      teams: assignedTeams,
      rounds: [round1],
      submissions: [],
      timerRemaining: s.timerDuration,
      timerIsRunning: false,
      timerFinished: false,
    }));

    return {
      success: true,
      message: `Started Round 1 with ${qualifiedTeams.length} active teams!`,
    };
  };

  // ─── TAB 4: Live Status & Game Control Actions ─────────────────────────────

  const startTimer = () => {
    updateAndBroadcast((s) => ({
      ...s,
      timerIsRunning: true,
      timerFinished: false,
    }));
  };

  const pauseTimer = () => {
    updateAndBroadcast((s) => ({
      ...s,
      timerIsRunning: false,
    }));
  };

  const resetTimer = (seconds?: number) => {
    updateAndBroadcast((s) => ({
      ...s,
      timerRemaining: seconds ?? s.timerDuration,
      timerIsRunning: false,
      timerFinished: false,
    }));
  };

  const openVotingPhase = () => {
    updateAndBroadcast((s) => ({
      ...s,
      phase: 'voting',
    }));
  };

  const setCurrentCollection = (collectionNumber: number) => {
    const valid = Math.max(1, Math.min(3, collectionNumber));
    updateAndBroadcast((s) => ({
      ...s,
      currentCollection: valid,
      timerRemaining: s.timerDuration,
      timerIsRunning: false,
      timerFinished: false,
    }));
  };

  const advanceToNextCollection = () => {
    updateAndBroadcast((s) => {
      const next = Math.min(3, s.currentCollection + 1);
      return {
        ...s,
        currentCollection: next,
        timerRemaining: s.timerDuration,
        timerIsRunning: false,
        timerFinished: false,
      };
    });
  };

  const submitAnswer = (teamNumber: number, answer: string, collectionNumber?: number) => {
    const now = new Date();
    const timeFormatted = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    updateAndBroadcast((s) => {
      const activeColl = collectionNumber ?? s.currentCollection;
      const activeRound = s.currentRound;

      const existingSubmissions = s.submissions.filter(
        (sub) => !(sub.teamNumber === teamNumber && sub.roundNumber === activeRound && sub.collectionNumber === activeColl)
      );
      const newSub: TeamSubmission = {
        teamNumber,
        roundNumber: activeRound,
        collectionNumber: activeColl,
        answer: answer.trim().toUpperCase(),
        submittedAt: Date.now(),
        timeFormatted,
      };

      const updatedTeams = s.teams.map((t) =>
        t.id === teamNumber
          ? { ...t, hasSubmittedWord: true, submittedWord: answer.trim().toUpperCase() }
          : t
      );

      return {
        ...s,
        teams: updatedTeams,
        submissions: [...existingSubmissions, newSub],
      };
    });
  };

  const castVote = (voterTeamId: number, targetTeamId: number) => {
    updateAndBroadcast((s) => {
      const rounds = [...s.rounds];
      const current = { ...rounds[rounds.length - 1] };
      current.votes = { ...current.votes, [voterTeamId]: targetTeamId };
      const alreadyVoted = current.voteOrder.includes(voterTeamId);
      const voteOrder = alreadyVoted ? current.voteOrder : [...current.voteOrder, voterTeamId];

      const firstCorrect = voteOrder.find(
        (vid) => current.imposterTeamIds.includes(current.votes[vid]) && !current.imposterTeamIds.includes(vid)
      ) ?? null;

      rounds[rounds.length - 1] = { ...current, voteOrder, firstCorrectTeamId: firstCorrect };
      const teams = s.teams.map((t) => (t.id === voterTeamId ? { ...t, votedFor: targetTeamId } : t));
      return { ...s, rounds, teams };
    });
  };

  const advanceToNextRound = () => {
    updateAndBroadcast((s) => {
      const nextRoundNum = s.currentRound + 1;
      const plan = s.roundPlans[nextRoundNum - 1] ?? {
        roundNumber: nextRoundNum,
        word: `WORD_R${nextRoundNum}`,
        hint: `Hint for round ${nextRoundNum}`,
        numImposters: 1,
      };

      const numImposters = Math.min(plan.numImposters, Math.max(1, s.teams.length - 1));
      const indices = [...Array(s.teams.length).keys()];
      const imposterIndices = new Set<number>();
      while (imposterIndices.size < numImposters && imposterIndices.size < s.teams.length) {
        imposterIndices.add(indices[Math.floor(Math.random() * indices.length)]);
      }

      const assignedTeams = s.teams.map((t, idx) => {
        const isImp = imposterIndices.has(idx);
        return {
          ...t,
          isImposter: isImp,
          word: isImp ? '' : plan.word,
          hint: isImp ? plan.hint : '',
          votedFor: null,
          hasSubmittedWord: false,
          submittedWord: '',
        };
      });

      const imposterTeamIds = assignedTeams.filter((t) => t.isImposter).map((t) => t.id);
      const newRound: Round = {
        number: nextRoundNum,
        word: plan.word,
        hint: plan.hint,
        imposterTeamId: imposterTeamIds[0] ?? 0,
        imposterTeamIds,
        votes: {},
        voteOrder: [],
        firstCorrectTeamId: null,
        winner: null,
        startTime: Date.now(),
        endTime: null,
      };

      return {
        ...s,
        currentRound: nextRoundNum,
        currentCollection: 1,
        phase: 'discussion',
        teams: assignedTeams,
        rounds: [...s.rounds, newRound],
        submissions: [],
        timerRemaining: s.timerDuration,
        timerIsRunning: false,
        timerFinished: false,
      };
    });
  };

  const revealWinnerAndFinish = () => {
    updateAndBroadcast((s) => {
      const rounds = [...s.rounds];
      if (rounds.length > 0) {
        const current = { ...rounds[rounds.length - 1] };
        current.endTime = Date.now();

        // Count votes
        const voteCounts: Record<number, number> = {};
        Object.values(current.votes).forEach((id) => {
          voteCounts[id] = (voteCounts[id] || 0) + 1;
        });

        const maxVotes = Math.max(...Object.values(voteCounts), 0);
        const mostVotedId = parseInt(
          Object.entries(voteCounts).find(([, v]) => v === maxVotes)?.[0] ?? '0'
        );

        const caught = current.imposterTeamIds.includes(mostVotedId);
        current.winner = caught ? 'hunters' : 'imposters';

        // Update scores
        const teams = s.teams.map((t) => ({
          ...t,
          score: t.score
            + (caught && !t.isImposter ? 1 : 0)
            + (!caught && t.isImposter ? 2 : 0),
        }));

        rounds[rounds.length - 1] = current;
        return {
          ...s,
          rounds,
          teams,
          phase: 'finished',
          isGameRunning: false, // Unlocks tabs 1 to 3!
          timerIsRunning: false,
        };
      }

      return {
        ...s,
        phase: 'finished',
        isGameRunning: false,
        timerIsRunning: false,
      };
    });
  };

  /**
   * Reset game progress:
   * - Preserves team setup (generatedTeams, numTeams) and planner data (roundPlans, totalRounds).
   * - Resets active round progress, scores, participants, submissions, and unlocks tabs 1 to 3.
   */
  const resetGameProgress = () => {
    updateAndBroadcast((s) => ({
      ...s,
      isGameRunning: false,
      phase: 'setup',
      currentRound: 0,
      currentCollection: 1,
      rounds: [],
      participants: [],
      submissions: [],
      timerRemaining: s.timerDuration,
      timerIsRunning: false,
      timerFinished: false,
      teams: buildTeamsFromGenerated(s.generatedTeams),
    }));
  };

  return (
    <GameContext.Provider
      value={{
        state,
        loginAdmin,
        logoutAdmin,
        setNumTeams,
        updateTeamCode,
        regenerateAllCodes,
        setGeneratedTeams,
        setNumRounds,
        updateRoundPlanItem,
        setRoundPlans,
        registerParticipant,
        removeParticipant,
        simulateParticipantJoin,
        clearParticipants,
        startGameWithActiveTeams,
        startTimer,
        pauseTimer,
        resetTimer,
        openVotingPhase,
        setCurrentCollection,
        advanceToNextCollection,
        submitAnswer,
        castVote,
        advanceToNextRound,
        revealWinnerAndFinish,
        resetGameProgress,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}
