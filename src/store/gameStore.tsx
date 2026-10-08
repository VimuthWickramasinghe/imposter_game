"use client";

import React, { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { GameContext } from './gameContext';
import {
  supabase,
  isSupabaseConfigured,
  loadTeamsFromDatabase,
  saveTeamSubmissionToDatabase,
  loadSubmissionsFromDatabase,
  clearAllSubmissionsFromDatabase,
  saveParticipantToDatabase,
  loadParticipantsFromDatabase,
  clearAllParticipantsFromDatabase,
  saveVoteToDatabase,
  loadVotesFromDatabase,
  clearAllVotesFromDatabase,
  saveGameStateToDatabase,
  loadGameStateFromDatabase,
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
  timerEndTime: number | null;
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
  timerEndTime: null,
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

export interface ConnectedDevice {
  deviceId: string;
  role: 'admin' | 'participant' | 'display' | 'guest';
  tableNumber?: number | null;
  page: string;
  onlineAt: number;
}

/**
 * Returns or creates a persistent device ID for this physical device.
 */
export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server_session';
  try {
    let devId = localStorage.getItem('imposter_device_id');
    if (!devId) {
      devId = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      localStorage.setItem('imposter_device_id', devId);
    }
    return devId;
  } catch {
    return `dev_anon_${Math.random().toString(36).slice(2, 7)}`;
  }
}

/**
 * Returns metadata about the current client for presence visualization.
 */
export function getClientMetadata(customPath?: string): { role: 'admin' | 'participant' | 'display' | 'guest'; tableNumber?: number | null; page: string } {
  if (typeof window === 'undefined') {
    return { role: 'guest', page: customPath || '/' };
  }
  const path = customPath || window.location.pathname;
  if (isLocalAdminSession() || path.startsWith('/admin')) {
    return { role: 'admin', page: path };
  }
  if (path.startsWith('/display')) {
    return { role: 'display', page: path };
  }
  let tableNum: number | null = null;
  try {
    const raw = sessionStorage.getItem('imposter-team') || localStorage.getItem('imposter-team');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.teamNumber === 'number') {
        tableNum = parsed.teamNumber;
      }
    }
  } catch {}

  if (tableNum !== null || path.startsWith('/participants')) {
    return { role: 'participant', tableNumber: tableNum, page: path };
  }
  return { role: 'guest', page: path };
}

/**
 * Checks if the current browser window is an authoritative host admin session.
 * Only the admin tab/session is allowed to broadcast game state updates across the room.
 */
export function isLocalAdminSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      sessionStorage.getItem('imposter_admin_logged_in') === 'true' ||
      window.location.pathname.startsWith('/admin')
    );
  } catch {
    return false;
  }
}

export function isDisplaySession(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.startsWith('/display');
}

export function isLocalAdminOrDisplaySession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      sessionStorage.getItem('imposter_admin_logged_in') === 'true' ||
      window.location.pathname.startsWith('/admin') ||
      window.location.pathname.startsWith('/display')
    );
  } catch {
    return false;
  }
}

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
      // Both admin panel and projector display are allowed to restore authoritative session from localStorage
      if (isLocalAdminOrDisplaySession()) {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') {
            const isActivelyRunning = Boolean(parsed.isGameRunning && parsed.currentRound && parsed.currentRound > 0);
            return sanitizeGameState({
              ...defaultState,
              ...parsed,
              participants: parsed.participants || [],
              submissions: isActivelyRunning ? (parsed.submissions || []) : [],
              rounds: isActivelyRunning ? (parsed.rounds || []) : [],
              phase: isActivelyRunning ? (parsed.phase || 'discussion') : 'setup',
              currentRound: isActivelyRunning ? (parsed.currentRound || 1) : 0,
              timerIsRunning: false,
              isAdminLoggedIn: isLocalAdminSession(),
            });
          }
        }
      } else {
        // Non-admin mobile participants on / or /participants:
        // Always start with clean default state! Purge any stale game state so refreshes never start a game prematurely.
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {}
      }
    } catch {
      // ignore parsing error
    }
  }
  return defaultState;
}

export interface GameContextType {
  state: GameState;
  connectedDevices: ConnectedDevice[];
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
  requestSync: () => void;
}

export function GameProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [state, setStateInternal] = useState<GameState>(getInitialState);
  const [connectedDevices, setConnectedDevices] = useState<ConnectedDevice[]>(() => {
    if (typeof window === 'undefined') return [];
    const meta = getClientMetadata();
    return [
      {
        deviceId: getOrCreateDeviceId(),
        role: meta.role,
        tableNumber: meta.tableNumber,
        page: meta.page,
        onlineAt: Date.now(),
      },
    ];
  });
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const supabaseChannelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);

  // Synchronize state changes to localStorage, BroadcastChannel, and Supabase Realtime
  // STRICT ARCHITECTURE: ONLY the host admin session is allowed to broadcast state updates!
  const updateAndBroadcast = (updater: (prev: GameState) => GameState) => {
    setStateInternal((prev) => {
      const intermediate = updater(prev);
      const nextVersion = (prev.stateVersion ?? 0) + 1;
      const next = sanitizeGameState({
        ...intermediate,
        stateVersion: nextVersion,
        updatedAt: Date.now(),
      });

      if (typeof window !== 'undefined' && isLocalAdminSession()) {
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

          // Persist authoritative game session in Supabase for disaster recovery
          saveGameStateToDatabase({
            stateVersion: next.stateVersion,
            phase: next.phase,
            currentRound: next.currentRound,
            currentCollection: next.currentCollection,
            timerDuration: next.timerDuration,
            timerEndTime: next.timerEndTime,
            timerIsRunning: next.timerIsRunning,
            stateJson: next,
          }).catch(() => {});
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

    // Helper to safely apply an incoming external state update from the host
    const applyIncomingState = (incoming: unknown) => {
      if (!incoming || typeof incoming !== 'object') return;
      const incState = incoming as Partial<GameState>;

      setStateInternal((current) => {
        const currentVer = current.stateVersion ?? 0;
        const incomingVer = incState.stateVersion ?? 0;

        // Ignore unversioned broadcasts from newly opened blank tabs
        if (incomingVer <= 0) {
          return current;
        }

        // Merge participants intelligently so incoming state never erases known participants with an empty list
        let mergedParticipants = current.participants || [];
        if (incState.participants && incState.participants.length > 0) {
          const existingIds = new Set(mergedParticipants.map((p) => p.id));
          const existingDevs = new Set(mergedParticipants.map((p) => p.deviceId).filter(Boolean));
          const toAdd = incState.participants.filter(
            (p) => !existingIds.has(p.id) && (!p.deviceId || !existingDevs.has(p.deviceId))
          );
          mergedParticipants = [...mergedParticipants, ...toAdd];
        }

        const merged = sanitizeGameState({
          ...current,
          ...(incState as GameState),
          participants: mergedParticipants,
          // CRITICAL: Preserve local admin login status! Remote broadcasts must NEVER grant or revoke admin status.
          isAdminLoggedIn: current.isAdminLoggedIn,
          stateVersion: Math.max(incomingVer, currentVer),
          updatedAt: incState.updatedAt || Date.now(),
        });

        // Save to localStorage for both Admin and Display clients
        if (typeof window !== 'undefined' && isLocalAdminOrDisplaySession()) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
          } catch {}
        }

        return merged;
      });
    };

    // Helper to immediately apply an authoritative host game reset
    const applyResetState = (resetPayload: unknown) => {
      if (!resetPayload || typeof resetPayload !== 'object') return;
      const s = resetPayload as GameState;
      setStateInternal((current) => {
        const resetClean: GameState = {
          ...current,
          ...s,
          isGameRunning: false,
          phase: 'setup',
          currentRound: 0,
          currentCollection: 1,
          rounds: [],
          participants: [],
          submissions: [],
          qualifiedTeamIds: [],
          timerIsRunning: false,
          timerEndTime: null,
          teams: buildTeamsFromGenerated(s.generatedTeams || current.generatedTeams),
          isAdminLoggedIn: current.isAdminLoggedIn,
          stateVersion: Math.max(s.stateVersion || 0, (current.stateVersion || 0) + 1),
          updatedAt: Date.now(),
        };

        if (typeof window !== 'undefined') {
          try {
            if (isLocalAdminSession()) {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(resetClean));
            } else {
              localStorage.removeItem(STORAGE_KEY);
            }
            sessionStorage.removeItem("imposter-team");
            localStorage.removeItem("imposter-team");
          } catch {}
        }

        return resetClean;
      });
    };

    // Helper to safely register a participant from an incoming cross-device or cross-tab broadcast
    const handleIncomingParticipantJoin = (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const p = payload as { id?: string; teamNumber: number; deviceId?: string; playerName?: string; joinedAt?: number };
      if (!p.teamNumber) return;

      const devId = p.deviceId;
      if (devId) {
        const devEntry: ConnectedDevice = {
          deviceId: devId,
          role: 'participant',
          tableNumber: p.teamNumber,
          page: '/participants',
          onlineAt: p.joinedAt || Date.now(),
        };
        setConnectedDevices((prev) => {
          const map = new Map(prev.map((d) => [d.deviceId, d]));
          map.set(devId, devEntry);
          return Array.from(map.values());
        });
      }

      setStateInternal((current) => {
        let updated: Participant[];
        if (devId) {
          const exists = current.participants.some((ep) => ep.deviceId === devId && ep.teamNumber === p.teamNumber);
          if (exists) return current;
          const filtered = current.participants.filter((ep) => ep.deviceId !== devId);
          const count = filtered.filter((ep) => ep.teamNumber === p.teamNumber).length + 1;
          const newPart: Participant = {
            id: p.id || `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            teamNumber: p.teamNumber,
            playerName: p.playerName || `Player ${count}`,
            deviceId: devId,
            joinedAt: p.joinedAt || Date.now(),
          };
          updated = [...filtered, newPart];
        } else {
          const count = current.participants.filter((ep) => ep.teamNumber === p.teamNumber).length + 1;
          const newPart: Participant = {
            id: p.id || `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            teamNumber: p.teamNumber,
            playerName: p.playerName || `Player ${count}`,
            deviceId: p.deviceId,
            joinedAt: p.joinedAt || Date.now(),
          };
          updated = [...current.participants, newPart];
        }

        const next = {
          ...current,
          participants: updated,
          updatedAt: Date.now(),
        };

        if (isLocalAdminSession()) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {}
          broadcastChannelRef.current?.postMessage({ type: 'STATE_UPDATE', payload: next });
          if (supabaseChannelRef.current) {
            supabaseChannelRef.current.send({
              type: 'broadcast',
              event: 'STATE_UPDATE',
              payload: next,
            });
          }
          saveGameStateToDatabase({
            stateVersion: next.stateVersion,
            phase: next.phase,
            currentRound: next.currentRound,
            currentCollection: next.currentCollection,
            timerDuration: next.timerDuration,
            timerEndTime: next.timerEndTime,
            timerIsRunning: next.timerIsRunning,
            stateJson: next,
          }).catch(() => {});
        } else if (isDisplaySession()) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {}
        }
        return next;
      });
    };

    let cleanup = () => {};

    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      broadcastChannelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'STATE_RESET' && event.data.payload) {
          applyResetState(event.data.payload);
        } else if (event.data?.type === 'STATE_UPDATE' && event.data.payload) {
          applyIncomingState(event.data.payload);
        } else if (event.data?.type === 'PARTICIPANT_JOINED' && event.data.payload) {
          handleIncomingParticipantJoin(event.data.payload);
        } else if (event.data?.type === 'REQUEST_SYNC') {
          setStateInternal((current) => {
            if (isLocalAdminSession() && broadcastChannelRef.current) {
              broadcastChannelRef.current.postMessage({
                type: 'STATE_UPDATE',
                payload: current,
              });
            }
            return current;
          });
        } else if (event.data?.type === 'PRESENCE_PING' && event.data.payload) {
          const dev = event.data.payload as ConnectedDevice;
          if (dev?.deviceId) {
            setConnectedDevices((prev) => {
              const map = new Map(prev.map((d) => [d.deviceId, d]));
              map.set(dev.deviceId, dev);
              return Array.from(map.values());
            });
          }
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

    // Supabase Realtime channel for cross-device sync & presence
    let cleanupSb = () => {};
    if (supabase && isSupabaseConfigured) {
      const myDeviceId = getOrCreateDeviceId();
      const sbChannel = supabase.channel('imposter_game_realtime_sync', {
        config: {
          presence: {
            key: myDeviceId,
          },
        },
      });
      supabaseChannelRef.current = sbChannel;

      const syncDevicesFromPresence = () => {
        try {
          const presenceState = sbChannel.presenceState();
          const devMap = new Map<string, ConnectedDevice>();

          // Always ensure current local device is included
          const localMeta = getClientMetadata(pathname || undefined);
          devMap.set(myDeviceId, {
            deviceId: myDeviceId,
            role: localMeta.role,
            tableNumber: localMeta.tableNumber,
            page: localMeta.page,
            onlineAt: Date.now(),
          });

          Object.entries(presenceState).forEach(([devKey, presences]) => {
            if (Array.isArray(presences) && presences.length > 0) {
              const latest = presences[presences.length - 1] as unknown as Partial<ConnectedDevice>;
              if (latest) {
                devMap.set(devKey, {
                  deviceId: devKey,
                  role: (latest.role as ConnectedDevice['role']) || 'guest',
                  tableNumber: latest.tableNumber ?? null,
                  page: latest.page || '/',
                  onlineAt: latest.onlineAt || Date.now(),
                });
              }
            }
          });

          setConnectedDevices(Array.from(devMap.values()));
        } catch {
          // ignore
        }
      };

      sbChannel
        .on('presence', { event: 'sync' }, () => {
          syncDevicesFromPresence();
        })
        .on('presence', { event: 'join' }, () => {
          syncDevicesFromPresence();
        })
        .on('presence', { event: 'leave' }, () => {
          syncDevicesFromPresence();
        })
        .on('broadcast', { event: 'STATE_RESET' }, ({ payload }) => {
          if (payload && typeof payload === 'object') {
            applyResetState(payload);
          }
        })
        .on('broadcast', { event: 'STATE_UPDATE' }, ({ payload }) => {
          if (payload && typeof payload === 'object') {
            applyIncomingState(payload);
          }
        })
        .on('broadcast', { event: 'PARTICIPANT_JOINED' }, ({ payload }) => {
          handleIncomingParticipantJoin(payload);
        })
        .on('broadcast', { event: 'CLUE_SUBMITTED' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const sub = payload as TeamSubmission;
          setStateInternal((current) => {
            const existing = current.submissions.filter(
              (s) => !(s.teamNumber === sub.teamNumber && s.roundNumber === sub.roundNumber && s.collectionNumber === sub.collectionNumber)
            );
            const updatedTeams = current.teams.map((t) =>
              t.id === sub.teamNumber ? { ...t, hasSubmittedWord: true, submittedWord: sub.answer } : t
            );
            const next = { ...current, teams: updatedTeams, submissions: [...existing, sub] };
            if (isLocalAdminSession()) {
              try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
            }
            return next;
          });
        })
        .on('broadcast', { event: 'VOTE_CAST' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const { voterTeamId, targetTeamId } = payload as { voterTeamId: number; targetTeamId: number };
          setStateInternal((current) => {
            const rounds = [...current.rounds];
            const rIdx = current.currentRound > 0 ? current.currentRound - 1 : rounds.length - 1;
            if (rIdx < 0 || !rounds[rIdx]) return current;
            const curRound = { ...rounds[rIdx] };
            curRound.votes = { ...curRound.votes, [voterTeamId]: targetTeamId };
            const already = curRound.voteOrder.includes(voterTeamId);
            const voteOrder = already ? curRound.voteOrder : [...curRound.voteOrder, voterTeamId];
            const imposterIds = curRound.imposterTeamIds.length > 0 ? curRound.imposterTeamIds : [curRound.imposterTeamId];
            const firstCorrect = voteOrder.find(
              (vid) => imposterIds.includes(curRound.votes[vid]) && !imposterIds.includes(vid)
            ) ?? null;
            curRound.voteOrder = voteOrder;
            curRound.firstCorrectTeamId = firstCorrect;
            rounds[rIdx] = curRound;
            const teams = current.teams.map((t) => (t.id === voterTeamId ? { ...t, votedFor: targetTeamId } : t));
            const next = { ...current, rounds, teams };
            if (isLocalAdminSession()) {
              try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
            }
            return next;
          });
        })
        .on('broadcast', { event: 'REQUEST_SYNC' }, () => {
          // If host receives request sync, broadcast current state to help new/rejoining participant
          setStateInternal((current) => {
            if (isLocalAdminSession() && supabaseChannelRef.current) {
              supabaseChannelRef.current.send({
                type: 'broadcast',
                event: 'STATE_UPDATE',
                payload: current,
              });
            }
            return current;
          });
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            try {
              const meta = getClientMetadata(pathname || undefined);
              await sbChannel.track({
                deviceId: myDeviceId,
                role: meta.role,
                tableNumber: meta.tableNumber,
                page: meta.page,
                onlineAt: Date.now(),
              });
            } catch {
              // ignore
            }
          }
        });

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

      // Load existing submissions from Supabase database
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

      // Load participants from Supabase database on mount
      loadParticipantsFromDatabase().then((res) => {
        if (res.success && res.data.length > 0) {
          setStateInternal((current) => {
            const existingDeviceIds = new Set(current.participants.map((p) => p.deviceId).filter(Boolean));
            const existingIds = new Set(current.participants.map((p) => p.id));
            const toAdd = res.data.filter((p) => !existingIds.has(p.id) && (!p.deviceId || !existingDeviceIds.has(p.deviceId)));
            if (toAdd.length === 0) return current;
            const next = {
              ...current,
              participants: [...current.participants, ...toAdd],
            };
            if (isLocalAdminOrDisplaySession()) {
              try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
            }
            return next;
          });
        }
      });

      // Periodic participant sync from Supabase database during lobby / setup phase
      const pollInterval = setInterval(() => {
        if (typeof window === 'undefined' || !isLocalAdminOrDisplaySession()) return;
        loadParticipantsFromDatabase().then((res) => {
          if (res.success && res.data) {
            setStateInternal((current) => {
              if (current.isGameRunning || current.currentRound > 0) return current;
              const existingDevIds = new Set(current.participants.map((p) => p.deviceId).filter(Boolean));
              const toAdd = res.data.filter((p) => p.deviceId && !existingDevIds.has(p.deviceId));
              if (toAdd.length === 0) return current;
              const next = {
                ...current,
                participants: [...current.participants, ...toAdd],
              };
              if (isLocalAdminOrDisplaySession()) {
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
              }
              return next;
            });
          }
        });
      }, 3000);

      // Load votes from Supabase database
      loadVotesFromDatabase().then((res) => {
        if (res.success && res.data.length > 0) {
          setStateInternal((current) => {
            if (current.rounds.length === 0) return current;
            const rounds = [...current.rounds];
            const rIdx = current.currentRound > 0 ? current.currentRound - 1 : rounds.length - 1;
            if (rIdx < 0 || !rounds[rIdx]) return current;
            const curRound = { ...rounds[rIdx] };
            const roundVotes = res.data.filter((v) => v.roundNumber === curRound.number);
            if (roundVotes.length === 0) return current;
            roundVotes.forEach((v) => {
              curRound.votes[v.voterTeamId] = v.targetTeamId;
              if (!curRound.voteOrder.includes(v.voterTeamId)) {
                curRound.voteOrder.push(v.voterTeamId);
              }
            });
            rounds[rIdx] = curRound;
            return { ...current, rounds };
          });
        }
      });

      // Load authoritative state session from Supabase database
      loadGameStateFromDatabase().then((res) => {
        if (res.success && res.stateJson) {
          applyIncomingState(res.stateJson);
        }
      });

      return () => {
        cleanup();
        cleanupSb();
        clearInterval(pollInterval);
      };
    }

    return () => {
      cleanup();
      cleanupSb();
    };
  }, []);

  // Sync client presence to Supabase and BroadcastChannel on route/metadata change
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const myDeviceId = getOrCreateDeviceId();
    const meta = getClientMetadata(pathname || undefined);
    const selfDevice: ConnectedDevice = {
      deviceId: myDeviceId,
      role: meta.role,
      tableNumber: meta.tableNumber,
      page: meta.page,
      onlineAt: Date.now(),
    };

    setConnectedDevices((prev) => {
      const map = new Map(prev.map((d) => [d.deviceId, d]));
      map.set(myDeviceId, selfDevice);
      return Array.from(map.values());
    });

    if (supabaseChannelRef.current) {
      supabaseChannelRef.current.track(selfDevice).catch(() => {});
    }

    if (broadcastChannelRef.current) {
      broadcastChannelRef.current.postMessage({
        type: 'PRESENCE_PING',
        payload: selfDevice,
      });
    }
  }, [pathname]);

  // Timer countdown ticker: computes locally from timestamp (ZERO WebSocket broadcasts per tick!)
  useEffect(() => {
    if (state.timerIsRunning && state.timerEndTime) {
      const interval = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((state.timerEndTime! - Date.now()) / 1000));
        setStateInternal((prev) => {
          if (prev.timerRemaining === remaining && (remaining > 0 || prev.timerFinished)) return prev;
          if (remaining <= 0) {
            playBellSound();
            return {
              ...prev,
              timerRemaining: 0,
              timerIsRunning: false,
              timerFinished: true,
            };
          }
          return {
            ...prev,
            timerRemaining: remaining,
          };
        });
      }, 250);

      return () => clearInterval(interval);
    }
  }, [state.timerIsRunning, state.timerEndTime]);

  // Restore admin session on mount if valid
  useEffect(() => {
    if (typeof window !== 'undefined' && isLocalAdminSession()) {
      setStateInternal((prev) => ({ ...prev, isAdminLoggedIn: true }));
    }
  }, []);

  const loginAdmin = (username: string, password = ''): boolean => {
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem('imposter_admin_logged_in', 'true');
      } catch {}
      const devId = getOrCreateDeviceId();
      const selfAdmin: ConnectedDevice = {
        deviceId: devId,
        role: 'admin',
        tableNumber: null,
        page: '/admin',
        onlineAt: Date.now(),
      };
      supabaseChannelRef.current?.track(selfAdmin).catch(() => {});
      broadcastChannelRef.current?.postMessage({
        type: 'PRESENCE_PING',
        payload: selfAdmin,
      });
    }
    setStateInternal((s) => ({
      ...s,
      admin: s.admin ?? { username, password, createdAt: Date.now() },
      isAdminLoggedIn: true,
    }));
    return true;
  };

  const logoutAdmin = () => {
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem('imposter_admin_logged_in');
      } catch {}
      const devId = getOrCreateDeviceId();
      const selfGuest: ConnectedDevice = {
        deviceId: devId,
        role: 'guest',
        tableNumber: null,
        page: '/admin',
        onlineAt: Date.now(),
      };
      supabaseChannelRef.current?.track(selfGuest).catch(() => {});
      broadcastChannelRef.current?.postMessage({
        type: 'PRESENCE_PING',
        payload: selfGuest,
      });
    }
    setStateInternal((s) => ({
      ...s,
      isAdminLoggedIn: false,
    }));
  };

  // ─── TAB 1: Team Setup Actions ─────────────────────────────────────────────

  const setNumTeams = (count: number) => {
    const validCount = Math.max(2, Math.min(50, count));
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

    const devId = deviceId || (typeof window !== 'undefined' ? localStorage.getItem('imposter_device_id') : '') || undefined;
    const participantName = playerName || `Player Table ${teamNumber}`;
    const participantId = `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    // 1. Persist to Supabase database for rock-solid durability
    if (devId) {
      saveParticipantToDatabase({
        teamNumber,
        deviceId: devId,
        playerName: participantName,
      }).catch(() => {});
    }

    // 2. Broadcast lightweight PARTICIPANT_JOINED event via Supabase
    if (supabaseChannelRef.current) {
      supabaseChannelRef.current.send({
        type: 'broadcast',
        event: 'PARTICIPANT_JOINED',
        payload: {
          id: participantId,
          teamNumber,
          playerName: participantName,
          deviceId: devId,
          joinedAt: Date.now(),
        },
      });
    }

    // Broadcast PARTICIPANT_JOINED via BroadcastChannel for same-browser tabs
    broadcastChannelRef.current?.postMessage({
      type: 'PARTICIPANT_JOINED',
      payload: {
        id: participantId,
        teamNumber,
        playerName: participantName,
        deviceId: devId,
        joinedAt: Date.now(),
      },
    });

    // 3. Update local state
    setStateInternal((s) => {
      let updatedParticipants: Participant[];
      if (devId) {
        const existingDevice = s.participants.find(
          (p) => p.deviceId === devId && p.teamNumber === teamNumber
        );
        if (existingDevice) return s;

        const filtered = s.participants.filter((p) => p.deviceId !== devId);
        const count = filtered.filter((p) => p.teamNumber === teamNumber).length + 1;
        const updatedParticipant: Participant = {
          id: participantId,
          teamNumber,
          playerName: participantName || `Player ${count}`,
          joinedAt: Date.now(),
          deviceId: devId,
        };
        updatedParticipants = [...filtered, updatedParticipant];
      } else {
        const count = s.participants.filter((p) => p.teamNumber === teamNumber).length + 1;
        const newParticipant: Participant = {
          id: participantId,
          teamNumber,
          playerName: participantName || `Player ${count}`,
          joinedAt: Date.now(),
          deviceId: devId,
        };
        updatedParticipants = [...s.participants, newParticipant];
      }

      const next = { ...s, participants: updatedParticipants, updatedAt: Date.now() };
      if (isLocalAdminSession()) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
        broadcastChannelRef.current?.postMessage({ type: 'STATE_UPDATE', payload: next });
        if (supabaseChannelRef.current) {
          supabaseChannelRef.current.send({
            type: 'broadcast',
            event: 'STATE_UPDATE',
            payload: next,
          });
        }
      }
      return next;
    });

    if (typeof window !== 'undefined') {
      const myDevId = devId || getOrCreateDeviceId();
      const selfPart: ConnectedDevice = {
        deviceId: myDevId,
        role: 'participant',
        tableNumber: teamNumber,
        page: '/participants',
        onlineAt: Date.now(),
      };
      supabaseChannelRef.current?.track(selfPart).catch(() => {});
      broadcastChannelRef.current?.postMessage({
        type: 'PRESENCE_PING',
        payload: selfPart,
      });
      setConnectedDevices((prev) => {
        const map = new Map(prev.map((d) => [d.deviceId, d]));
        map.set(myDevId, selfPart);
        return Array.from(map.values());
      });
    }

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
    const simDevId = `sim_dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newParticipant: Participant = {
      id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      teamNumber,
      playerName: `Player ${count}`,
      joinedAt: Date.now(),
      deviceId: simDevId,
    };

    saveParticipantToDatabase({
      teamNumber,
      deviceId: simDevId,
      playerName: newParticipant.playerName,
    }).catch(() => {});

    const simDevice: ConnectedDevice = {
      deviceId: simDevId,
      role: 'participant',
      tableNumber: teamNumber,
      page: '/participants',
      onlineAt: Date.now(),
    };
    setConnectedDevices((prev) => {
      const map = new Map(prev.map((d) => [d.deviceId, d]));
      map.set(simDevId, simDevice);
      return Array.from(map.values());
    });

    updateAndBroadcast((s) => ({
      ...s,
      participants: [...s.participants, newParticipant],
    }));
  };

  const clearParticipants = () => {
    clearAllParticipantsFromDatabase().catch(() => {});
    setConnectedDevices((prev) => prev.filter((d) => !d.deviceId.startsWith('sim_')));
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
      timerEndTime: null,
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
    updateAndBroadcast((s) => {
      const remaining = s.timerRemaining > 0 ? s.timerRemaining : s.timerDuration;
      return {
        ...s,
        timerRemaining: remaining,
        timerEndTime: Date.now() + remaining * 1000,
        timerIsRunning: true,
        timerFinished: false,
      };
    });
  };

  const pauseTimer = () => {
    updateAndBroadcast((s) => {
      const remaining = s.timerEndTime
        ? Math.max(0, Math.ceil((s.timerEndTime - Date.now()) / 1000))
        : s.timerRemaining;
      return {
        ...s,
        timerRemaining: remaining,
        timerEndTime: null,
        timerIsRunning: false,
      };
    });
  };

  const resetTimer = (seconds?: number) => {
    const dur = seconds ?? state.timerDuration;
    updateAndBroadcast((s) => ({
      ...s,
      timerRemaining: dur,
      timerEndTime: null,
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
      timerEndTime: null,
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
        timerEndTime: null,
        timerIsRunning: false,
        timerFinished: false,
      };
    });
  };

  const submitAnswer = (teamNumber: number, answer: string, collectionNumber?: number) => {
    const now = new Date();
    const timeFormatted = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const trimmedAnswer = answer.trim().toUpperCase();
    const activeColl = collectionNumber ?? state.currentCollection ?? 1;
    const activeRound = state.currentRound || 1;

    // 1. Persist to Supabase database table "team_submissions"
    saveTeamSubmissionToDatabase({
      teamNumber,
      roundNumber: activeRound,
      collectionNumber: activeColl,
      answer: trimmedAnswer,
      timeFormatted,
    }).catch((err) => {
      console.error('Failed to save clue submission to Supabase:', err);
    });

    const newSub: TeamSubmission = {
      teamNumber,
      roundNumber: activeRound,
      collectionNumber: activeColl,
      answer: trimmedAnswer,
      submittedAt: Date.now(),
      timeFormatted,
    };

    // 2. Broadcast lightweight CLUE_SUBMITTED event
    if (supabaseChannelRef.current) {
      supabaseChannelRef.current.send({
        type: 'broadcast',
        event: 'CLUE_SUBMITTED',
        payload: newSub,
      });
    }

    // 3. Update local state
    setStateInternal((s) => {
      const existingSubmissions = s.submissions.filter(
        (sub) => !(sub.teamNumber === teamNumber && sub.roundNumber === activeRound && sub.collectionNumber === activeColl)
      );
      const updatedTeams = s.teams.map((t) =>
        t.id === teamNumber
          ? { ...t, hasSubmittedWord: true, submittedWord: trimmedAnswer }
          : t
      );
      const next = {
        ...s,
        teams: updatedTeams,
        submissions: [...existingSubmissions, newSub],
      };
      if (isLocalAdminSession()) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
      }
      return next;
    });
  };

  const castVote = (voterTeamId: number, targetTeamId: number) => {
    if (voterTeamId === targetTeamId) return; // Prevent voting for own team
    const activeRoundNum = state.currentRound || 1;

    // 1. Persist to Supabase table "game_votes"
    saveVoteToDatabase({
      roundNumber: activeRoundNum,
      voterTeamId,
      targetTeamId,
    }).catch(() => {});

    // 2. Broadcast lightweight VOTE_CAST event
    if (supabaseChannelRef.current) {
      supabaseChannelRef.current.send({
        type: 'broadcast',
        event: 'VOTE_CAST',
        payload: { voterTeamId, targetTeamId, roundNumber: activeRoundNum },
      });
    }

    // 3. Update local state
    setStateInternal((s) => {
      const rounds = [...s.rounds];
      const rIdx = s.currentRound > 0 ? s.currentRound - 1 : rounds.length - 1;
      if (rIdx < 0 || !rounds[rIdx]) return s;
      const current = { ...rounds[rIdx] };
      current.votes = { ...current.votes, [voterTeamId]: targetTeamId };
      const alreadyVoted = current.voteOrder.includes(voterTeamId);
      const voteOrder = alreadyVoted ? current.voteOrder : [...current.voteOrder, voterTeamId];

      const imposterIds = current.imposterTeamIds.length > 0 ? current.imposterTeamIds : [current.imposterTeamId];
      const firstCorrect = voteOrder.find(
        (vid) => imposterIds.includes(current.votes[vid]) && !imposterIds.includes(vid)
      ) ?? null;

      rounds[rIdx] = { ...current, voteOrder, firstCorrectTeamId: firstCorrect };
      const teams = s.teams.map((t) => (t.id === voterTeamId ? { ...t, votedFor: targetTeamId } : t));
      const next = { ...s, rounds, teams };
      if (isLocalAdminSession()) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
      }
      return next;
    });
  };

  /**
   * Resolves the current round:
   * - Tallies votes using majority / plurality logic.
   * - Imposter is caught if an imposter team receives the highest votes (or ties for highest).
   * - Imposter survives if hunters voted for an innocent table or didn't identify imposter.
   * - Awards points:
   *   * Imposter survived (+3 pts each imposter).
   *   * Hunters caught imposter: each correct hunter +1 pt, first correct hunter +1 bonus pt (+2 total).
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

    // Count votes for each target table
    const voteCounts: Record<number, number> = {};
    Object.values(current.votes).forEach((targetId) => {
      voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
    });

    const imposterIds = current.imposterTeamIds.length > 0
      ? current.imposterTeamIds
      : [current.imposterTeamId];

    // Find the highest vote tally
    const maxVotes = Math.max(...Object.values(voteCounts), 0);
    const topVotedTeamIds = maxVotes > 0
      ? Object.entries(voteCounts)
          .filter(([_, count]) => count === maxVotes)
          .map(([targetIdStr]) => Number(targetIdStr))
      : [];

    // Imposter caught if an imposter team received the highest votes (majority / plurality)
    const imposterCaught = topVotedTeamIds.some((id) => imposterIds.includes(id));
    current.winner = imposterCaught ? 'hunters' : 'imposters';

    // Identify which hunters correctly voted for an imposter
    const correctHunterVoters = Object.entries(current.votes)
      .filter(([voterIdStr, targetId]) => {
        const vid = Number(voterIdStr);
        return imposterIds.includes(targetId) && !imposterIds.includes(vid);
      })
      .map(([voterIdStr]) => Number(voterIdStr));

    const roundScoresAwarded: Record<number, number> = {};
    const winningTeamIds: number[] = [];

    if (!imposterCaught) {
      // Imposters survived! Award +3 points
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
        timerEndTime: null,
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
        timerEndTime: null,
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
        timerEndTime: null,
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
    clearAllParticipantsFromDatabase().catch(() => {});
    clearAllVotesFromDatabase().catch(() => {});

    setStateInternal((s) => {
      const nextVer = (s.stateVersion || 0) + 1;
      const resetState: GameState = {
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
        timerEndTime: null,
        timerIsRunning: false,
        timerFinished: false,
        teams: buildTeamsFromGenerated(s.generatedTeams),
        stateVersion: nextVer,
        updatedAt: Date.now(),
      };

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(resetState));
          sessionStorage.removeItem("imposter-team");
          localStorage.removeItem("imposter-team");
        } catch {}

        broadcastChannelRef.current?.postMessage({ type: 'STATE_RESET', payload: resetState });
        broadcastChannelRef.current?.postMessage({ type: 'STATE_UPDATE', payload: resetState });

        if (supabaseChannelRef.current) {
          supabaseChannelRef.current.send({
            type: 'broadcast',
            event: 'STATE_RESET',
            payload: resetState,
          });
          supabaseChannelRef.current.send({
            type: 'broadcast',
            event: 'STATE_UPDATE',
            payload: resetState,
          });
        }

        saveGameStateToDatabase({
          stateVersion: resetState.stateVersion,
          phase: resetState.phase,
          currentRound: resetState.currentRound,
          currentCollection: resetState.currentCollection,
          timerDuration: resetState.timerDuration,
          timerEndTime: null,
          timerIsRunning: false,
          stateJson: resetState,
        }).catch(() => {});
      }

      return resetState;
    });
  };

  const requestSync = useCallback(() => {
    if (typeof window !== 'undefined') {
      const myDeviceId = getOrCreateDeviceId();
      const meta = getClientMetadata(pathname || undefined);
      const selfDevice: ConnectedDevice = {
        deviceId: myDeviceId,
        role: meta.role,
        tableNumber: meta.tableNumber,
        page: meta.page,
        onlineAt: Date.now(),
      };

      broadcastChannelRef.current?.postMessage({ type: 'REQUEST_SYNC' });
      broadcastChannelRef.current?.postMessage({
        type: 'PRESENCE_PING',
        payload: selfDevice,
      });

      if (supabaseChannelRef.current) {
        supabaseChannelRef.current.send({
          type: 'broadcast',
          event: 'REQUEST_SYNC',
          payload: {},
        });
        supabaseChannelRef.current.track(selfDevice).catch(() => {});
      }
    }
  }, [pathname]);

  return (
    <GameContext.Provider
      value={{
        state,
        connectedDevices,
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
        requestSync,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}
