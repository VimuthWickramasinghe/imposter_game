"use client";

import React, { useState, useEffect, useRef, type ReactNode } from 'react';
import { GameContext } from './gameContext';
import {
  supabase,
  isSupabaseConfigured,
  loadTeamsFromDatabase,
  saveTeamSubmissionToDatabase,
  loadSubmissionsFromDatabase,
  clearAllSubmissionsFromDatabase,
} from '@/lib/supabase';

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
  deviceId?: string;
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
  qualifiedTeamIds?: number[];
  participants: Participant[];
  submissions: TeamSubmission[];
  rounds: Round[];
  timerDuration: number;
  timerRemaining: number;
  timerIsRunning: boolean;
  timerFinished: boolean;
  access: AccessSettings;
  stateVersion: number;
  updatedAt: number;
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
  qualifiedTeamIds: [],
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
  stateVersion: 0,
  updatedAt: 0,
};

const STORAGE_KEY = 'imposter_game_state_v2';
const BROADCAST_CHANNEL_NAME = 'imposter_game_sync_v2';

/**
 * Ensures eliminated teams never reappear once a game is in progress.
 * If the game is running or past round 0, filters teams to only those that qualified.
 */
function sanitizeGameState(s: GameState): GameState {
  if (s.isGameRunning || s.currentRound > 0) {
    if (s.qualifiedTeamIds && s.qualifiedTeamIds.length > 0) {
      const qSet = new Set(s.qualifiedTeamIds);
      return {
        ...s,
        teams: s.teams.filter((t) => qSet.has(t.id)),
      };
    } else if (s.participants && s.participants.length > 0) {
      const pSet = new Set(s.participants.map((p) => p.teamNumber));
      const qList = Array.from(pSet);
      return {
        ...s,
        qualifiedTeamIds: qList,
        teams: s.teams.filter((t) => pSet.has(t.id)),
      };
    }
  }
  return s;
}

function getInitialState(): GameState {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return sanitizeGameState({
            ...defaultState,
            ...parsed,
            timerIsRunning: false, // Don't resume timer automatically on page reload
          });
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
  registerParticipant: (teamNumber: number, code: string, playerName?: string, deviceId?: string) => boolean;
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
  revealRoundResults: () => void;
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
      const intermediate = updater(prev);
      const nextVersion = (prev.stateVersion ?? 0) + 1;
      const next = sanitizeGameState({
        ...intermediate,
        stateVersion: nextVersion,
        updatedAt: Date.now(),
      });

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

    // Helper to safely apply an incoming external state update
    const applyIncomingState = (incoming: unknown) => {
      if (!incoming || typeof incoming !== 'object') return;
      const incState = incoming as Partial<GameState>;

      setStateInternal((current) => {
        // Protect active game from being reverted by stale or unstarted broadcasts
        const currentActive = current.isGameRunning || current.currentRound > 0;
        const incomingActive = incState.isGameRunning || (incState.currentRound ?? 0) > 0;

        if (currentActive && !incomingActive) {
          // Do not allow an unstarted state from another device to overwrite an active running game!
          return current;
        }

        // If incoming version is strictly older than current, ignore it
        const currentVer = current.stateVersion ?? 0;
        const incomingVer = incState.stateVersion ?? 0;
        if (incomingVer > 0 && currentVer > 0 && incomingVer < currentVer) {
          return current;
        }

        return sanitizeGameState(incState as GameState);
      });
    };

    let cleanup = () => {};

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      broadcastChannelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'STATE_UPDATE' && event.data.payload) {
          applyIncomingState(event.data.payload);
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
            applyIncomingState(parsed);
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
            applyIncomingState(payload);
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
              return sanitizeGameState({
                ...current,
                numTeams: loadedTeams.length,
                generatedTeams: loadedTeams,
                teams: buildTeamsFromGenerated(loadedTeams),
              });
            }
            return current;
          });
        }
      });

      // Load existing submissions from Supabase database if local submissions are empty
      loadSubmissionsFromDatabase().then((res) => {
        if (res.success && res.data.length > 0) {
          setStateInternal((current) => {
            if (current.submissions.length === 0) {
              return sanitizeGameState({
                ...current,
                submissions: res.data,
              });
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
      if (s.isGameRunning || s.currentRound > 0) return s;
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
    updateAndBroadcast((s) => {
      if (s.isGameRunning || s.currentRound > 0) return s;
      return {
        ...s,
        generatedTeams: s.generatedTeams.map((t) =>
          t.teamNumber === teamNumber ? { ...t, teamCode: lettersOnly } : t
        ),
      };
    });
  };

  const regenerateAllCodes = () => {
    updateAndBroadcast((s) => {
      if (s.isGameRunning || s.currentRound > 0) return s;
      return {
        ...s,
        generatedTeams: s.generatedTeams.map((t) => ({
          ...t,
          teamCode: generate4LetterCode(),
        })),
      };
    });
  };

  const setGeneratedTeams = (teams: GeneratedTeam[]) => {
    updateAndBroadcast((s) => {
      if (s.isGameRunning || s.currentRound > 0) {
        return {
          ...s,
          numTeams: teams.length,
          generatedTeams: teams,
        };
      }
      return {
        ...s,
        numTeams: teams.length,
        generatedTeams: teams,
        teams: buildTeamsFromGenerated(teams),
      };
    });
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

  const registerParticipant = (teamNumber: number, code: string, playerName?: string, deviceId?: string): boolean => {
    // If the game has already started, only allow joining if the team has NOT been eliminated!
    const isGameStarted = state.isGameRunning || state.currentRound > 0;
    if (isGameStarted) {
      const activeIds = state.teams.map((t) => t.id);
      if (!activeIds.includes(teamNumber)) {
        return false; // Eliminated team!
      }
    }

    updateAndBroadcast((s) => {
      const gameInProgress = s.isGameRunning || s.currentRound > 0;
      if (gameInProgress) {
        const activeIds = s.teams.map((t) => t.id);
        if (!activeIds.includes(teamNumber)) {
          return s; // Eliminated team!
        }
      }

      // If this device has already registered for this team, do not count as a new participant!
      if (deviceId) {
        const existingDevice = s.participants.find(
          (p) => p.deviceId === deviceId && p.teamNumber === teamNumber
        );
        if (existingDevice) {
          // Already logged in from this device, keep state unchanged
          return s;
        }

        // If the device switched teams, replace the old registration
        const existingOnOtherTeam = s.participants.find((p) => p.deviceId === deviceId);
        if (existingOnOtherTeam) {
          const filtered = s.participants.filter((p) => p.deviceId !== deviceId);
          const count = filtered.filter((p) => p.teamNumber === teamNumber).length + 1;
          const updatedParticipant: Participant = {
            id: existingOnOtherTeam.id,
            teamNumber,
            playerName: playerName || existingOnOtherTeam.playerName || `Player ${count}`,
            joinedAt: Date.now(),
            deviceId,
          };
          return {
            ...s,
            participants: [...filtered, updatedParticipant],
          };
        }
      }

      const count = s.participants.filter((p) => p.teamNumber === teamNumber).length + 1;
      const newParticipant: Participant = {
        id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        teamNumber,
        playerName: playerName || `Player ${count}`,
        joinedAt: Date.now(),
        deviceId,
      };

      return {
        ...s,
        participants: [...s.participants, newParticipant],
      };
    });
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
      qualifiedTeamIds: assignedTeams.map((t) => t.id),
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
    const trimmedAnswer = answer.trim().toUpperCase();

    // Persist to Supabase database table "team_submissions"
    saveTeamSubmissionToDatabase({
      teamNumber,
      roundNumber: state.currentRound || 1,
      collectionNumber: collectionNumber ?? state.currentCollection ?? 1,
      answer: trimmedAnswer,
      timeFormatted,
    }).catch((err) => {
      console.error('Failed to save clue submission to Supabase:', err);
    });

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
        answer: trimmedAnswer,
        submittedAt: Date.now(),
        timeFormatted,
      };

      const updatedTeams = s.teams.map((t) =>
        t.id === teamNumber
          ? { ...t, hasSubmittedWord: true, submittedWord: trimmedAnswer }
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

  /**
   * Resolves the current round:
   * - Tallies votes and determines if the imposter was caught.
   * - Awards points:
   *   * Imposter survived (+3 pts each imposter).
   *   * Hunters caught imposter: each correct hunter +1 pt, first correct hunter +1 bonus pt (+2 total).
   * - Records winningTeamIds, roundScoresAwarded, highestScoreAfterRound, topTeamIdsAfterRound, isRevealed.
   * - If already resolved, returns without duplicating score increments.
   */
  const resolveRoundState = (s: GameState): { rounds: Round[]; teams: Team[] } => {
    const rounds = [...s.rounds];
    if (rounds.length === 0) return { rounds, teams: s.teams };

    const currentIdx = s.currentRound - 1;
    const current = { ...(rounds[currentIdx] ?? rounds[rounds.length - 1]) };

    // Prevent double score awarding if already revealed
    if (current.isRevealed && current.roundScoresAwarded) {
      return { rounds, teams: s.teams };
    }

    current.endTime = current.endTime ?? Date.now();
    current.isRevealed = true;

    // Count votes
    const voteCounts: Record<number, number> = {};
    Object.values(current.votes).forEach((targetId) => {
      voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
    });

    const imposterIds = current.imposterTeamIds.length > 0
      ? current.imposterTeamIds
      : [current.imposterTeamId];

    // Identify which hunters voted for an imposter
    const correctHunterVoters = Object.entries(current.votes)
      .filter(([voterIdStr, targetId]) => {
        const vid = Number(voterIdStr);
        return imposterIds.includes(targetId) && !imposterIds.includes(vid);
      })
      .map(([voterIdStr]) => Number(voterIdStr));

    // Imposter survived if NO hunter correctly voted for them
    const imposterCaught = correctHunterVoters.length > 0;
    current.winner = imposterCaught ? 'hunters' : 'imposters';

    const roundScoresAwarded: Record<number, number> = {};
    const winningTeamIds: number[] = [];

    if (!imposterCaught) {
      // Imposters survived!
      imposterIds.forEach((impId) => {
        roundScoresAwarded[impId] = (roundScoresAwarded[impId] || 0) + 3;
        winningTeamIds.push(impId);
      });
    } else {
      // Hunters caught imposter!
      // Each hunter who voted for an imposter gets 1 point
      correctHunterVoters.forEach((voterId) => {
        roundScoresAwarded[voterId] = (roundScoresAwarded[voterId] || 0) + 1;
        winningTeamIds.push(voterId);
      });

      // Fastest / first correct hunter gets 1 extra bonus point (+2 pts total)
      if (current.firstCorrectTeamId && !imposterIds.includes(current.firstCorrectTeamId)) {
        roundScoresAwarded[current.firstCorrectTeamId] =
          (roundScoresAwarded[current.firstCorrectTeamId] || 0) + 1;
        // Place first correct at the start of winning team list
        if (!winningTeamIds.includes(current.firstCorrectTeamId)) {
          winningTeamIds.unshift(current.firstCorrectTeamId);
        }
      }
    }

    current.winningTeamIds = winningTeamIds;
    current.roundScoresAwarded = roundScoresAwarded;

    // Apply scores to teams
    const updatedTeams = s.teams.map((t) => ({
      ...t,
      score: t.score + (roundScoresAwarded[t.id] || 0),
    }));

    // Record highest score & leaders after this round
    const maxScore = Math.max(...updatedTeams.map((t) => t.score), 0);
    current.highestScoreAfterRound = maxScore;
    current.topTeamIdsAfterRound = updatedTeams
      .filter((t) => t.score === maxScore && maxScore > 0)
      .map((t) => t.id);

    rounds[currentIdx] = current;
    return { rounds, teams: updatedTeams };
  };

  const revealRoundResults = () => {
    updateAndBroadcast((s) => {
      const { rounds, teams } = resolveRoundState(s);
      return {
        ...s,
        phase: 'reveal',
        rounds,
        teams,
        timerIsRunning: false,
      };
    });
  };

  const advanceToNextRound = () => {
    updateAndBroadcast((s) => {
      const { rounds: resolvedRounds, teams: scoredTeams } = resolveRoundState(s);
      const nextRoundNum = s.currentRound + 1;
      const plan = s.roundPlans[nextRoundNum - 1] ?? {
        roundNumber: nextRoundNum,
        word: `WORD_R${nextRoundNum}`,
        hint: `Hint for round ${nextRoundNum}`,
        numImposters: 1,
      };

      const numImposters = Math.min(plan.numImposters, Math.max(1, scoredTeams.length - 1));
      const indices = [...Array(scoredTeams.length).keys()];
      const imposterIndices = new Set<number>();
      while (imposterIndices.size < numImposters && imposterIndices.size < scoredTeams.length) {
        imposterIndices.add(indices[Math.floor(Math.random() * indices.length)]);
      }

      const assignedTeams = scoredTeams.map((t, idx) => {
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
        rounds: [...resolvedRounds, newRound],
        submissions: [],
        timerRemaining: s.timerDuration,
        timerIsRunning: false,
        timerFinished: false,
      };
    });
  };

  const revealWinnerAndFinish = () => {
    updateAndBroadcast((s) => {
      const { rounds, teams } = resolveRoundState(s);
      return {
        ...s,
        phase: 'finished',
        rounds,
        teams,
        isGameRunning: false, // Unlocks tabs 1 to 3!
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
    clearAllSubmissionsFromDatabase().catch(() => {});

    updateAndBroadcast((s) => ({
      ...s,
      isGameRunning: false,
      phase: 'setup',
      currentRound: 0,
      currentCollection: 1,
      rounds: [],
      participants: [],
      submissions: [],
      qualifiedTeamIds: [],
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
        revealRoundResults,
        revealWinnerAndFinish,
        resetGameProgress,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}
