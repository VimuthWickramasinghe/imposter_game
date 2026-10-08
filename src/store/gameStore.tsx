"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { GameContext } from './gameContext';
import { EMPTY_GAME_VIEW, getDeviceId, getGameClient, type PlayerSession } from '@/lib/game-client';
import type { GameAction } from '@/lib/game-engine';
import type { GameState, GeneratedTeam, RoundPlanItem } from '@/lib/game-model';
import { withRequestTimeout } from '@/lib/request-timeout';
export * from '@/lib/game-model';

export interface GameContextType {
  state: GameState;
  isReady: boolean;
  session: PlayerSession | null;
  connection: 'connecting' | 'connected' | 'reconnecting';
  loginAdmin: (username: string, password?: string) => Promise<boolean>;
  logoutAdmin: () => Promise<void>;
  setNumTeams: (count: number) => void;
  updateTeamCode: (teamNumber: number, code: string) => void;
  regenerateAllCodes: () => void;
  setGeneratedTeams: (teams: GeneratedTeam[]) => void;
  setNumRounds: (count: number) => void;
  updateRoundPlanItem: (index: number, update: Partial<RoundPlanItem>) => void;
  setRoundPlans: (plans: RoundPlanItem[]) => void;
  registerParticipant: (teamNumber: number, code: string, playerName?: string) => Promise<boolean>;
  removeParticipant: (participantId: string) => void;
  simulateParticipantJoin: (teamNumber: number) => void;
  clearParticipants: () => void;
  startGameWithActiveTeams: () => Promise<{ success: boolean; message: string }>;
  startTimer: () => void;
  pauseTimer: () => void;
  resetTimer: (seconds?: number) => void;
  openVotingPhase: () => void;
  setCurrentCollection: (number: number) => void;
  advanceToNextCollection: () => void;
  submitAnswer: (teamNumber: number, answer: string, collectionNumber?: number) => Promise<void>;
  castVote: (voterTeamId: number, targetTeamId: number) => Promise<void>;
  advanceToNextRound: () => void;
  revealRoundResults: () => void;
  revealWinnerAndFinish: () => void;
  resetGameProgress: () => void;
}

function playBellSound() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.frequency.value = 880; gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
    osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.8);
    osc.onended = () => { void ctx.close(); };
  } catch { /* Browser audio may require a user interaction. */ }
}

export function GameProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const audience = pathname.startsWith('/admin') ? 'admin' : pathname.startsWith('/display') ? 'display' : 'player';
  const client = useMemo(() => getGameClient(audience), [audience]);
  const view = useSyncExternalStore(client.subscribe, client.getSnapshot, () => EMPTY_GAME_VIEW);
  const wasRunning = useRef(false);
  useEffect(() => {
    client.start();
    const recover = () => { if (document.visibilityState === 'visible') void client.refresh(); };
    window.addEventListener('online', recover); window.addEventListener('focus', recover);
    document.addEventListener('visibilitychange', recover);
    return () => { client.stop(); window.removeEventListener('online', recover); window.removeEventListener('focus', recover); document.removeEventListener('visibilitychange', recover); };
  }, [client]);
  useEffect(() => {
    if (wasRunning.current && view.state.timerFinished) playBellSound();
    wasRunning.current = view.state.timerIsRunning;
  }, [view.state.timerIsRunning, view.state.timerFinished]);

  const actions = useMemo(() => {
    const send = (action: GameAction) => { void client.send(action).catch(() => {}); };
    const scope = () => ({ roundNumber: client.getSnapshot().state.currentRound, collectionNumber: client.getSnapshot().state.currentCollection });
    const round = () => ({ roundNumber: client.getSnapshot().state.currentRound });
    return {
      loginAdmin: async (username: string, password = '') => {
        const response = await withRequestTimeout(signal => fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }), signal }));
        if (!response.ok) return false;
        await client.refresh();
        if (!client.getSnapshot().state.isAdminLoggedIn) await client.refresh();
        return client.getSnapshot().state.isAdminLoggedIn;
      },
      logoutAdmin: async () => { await fetch('/api/session', { method: 'DELETE' }); await client.refresh(); },
      setNumTeams: (count: number) => send({ type: 'setNumTeams', count }),
      updateTeamCode: (teamNumber: number, code: string) => send({ type: 'updateTeamCode', teamNumber, code: code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) }),
      regenerateAllCodes: () => send({ type: 'regenerateAllCodes' }),
      setGeneratedTeams: (teams: GeneratedTeam[]) => send({ type: 'setGeneratedTeams', teams }),
      setNumRounds: (count: number) => send({ type: 'setNumRounds', count }),
      updateRoundPlanItem: (index: number, update: Partial<RoundPlanItem>) => send({ type: 'updateRoundPlanItem', index, update }),
      setRoundPlans: (plans: RoundPlanItem[]) => send({ type: 'setRoundPlans', plans }),
      registerParticipant: async (teamNumber: number, code: string, playerName?: string) => {
        await client.send({ type: 'join', teamNumber, code, playerName, deviceId: client.getSnapshot().session?.id ?? getDeviceId() }); return true;
      },
      removeParticipant: (participantId: string) => send({ type: 'removeParticipant', participantId }),
      simulateParticipantJoin: (teamNumber: number) => send({ type: 'simulateParticipantJoin', teamNumber }),
      clearParticipants: () => send({ type: 'clearParticipants' }),
      startGameWithActiveTeams: async () => {
        try { await client.send({ type: 'startGame' }); return { success: true, message: 'Round 1 started.' }; }
        catch (error) { return { success: false, message: error instanceof Error ? error.message : 'Could not start the game.' }; }
      },
      startTimer: () => send({ type: 'startTimer', ...scope() }),
      pauseTimer: () => send({ type: 'pauseTimer', ...scope() }),
      resetTimer: (seconds?: number) => send({ type: 'resetTimer', ...scope(), seconds }),
      openVotingPhase: () => send({ type: 'openVotingPhase', ...round() }),
      setCurrentCollection: (nextCollection: number) => send({ type: 'setCurrentCollection', ...scope(), nextCollection }),
      advanceToNextCollection: () => send({ type: 'advanceToNextCollection', ...scope() }),
      submitAnswer: (teamNumber: number, answer: string, collectionNumber?: number) => client.send({ type: 'submitAnswer', ...scope(), collectionNumber: collectionNumber ?? scope().collectionNumber, teamNumber, answer }),
      castVote: (voterTeamId: number, targetTeamId: number) => client.send({ type: 'castVote', ...round(), voterTeamId, targetTeamId }),
      advanceToNextRound: () => send({ type: 'advanceToNextRound', ...round() }),
      revealRoundResults: () => send({ type: 'revealRoundResults', ...round() }),
      revealWinnerAndFinish: () => send({ type: 'finishGame', ...round() }),
      resetGameProgress: () => send({ type: 'resetGame' }),
    };
  }, [client]);

  return <GameContext.Provider value={{ state: view.state, session: view.session, isReady: view.ready, connection: view.connection, ...actions }}>
    {children}
    {(view.connection !== 'connected' || view.error) && <div role="status" aria-live="polite" style={{ position: 'fixed', left: 12, right: 12, bottom: 12, zIndex: 100, padding: '12px 16px', borderRadius: 10, background: '#fff7dc', color: '#613e00', boxShadow: '0 2px 12px #0002', fontSize: 14 }}>
      {view.error || (view.connection === 'connecting' ? 'Connecting to the game…' : 'Reconnecting… Your session is saved. Keep this screen open.')}
      {view.error && <button onClick={client.clearError} style={{ marginLeft: 16 }} aria-label="Dismiss message">×</button>}
    </div>}
  </GameContext.Provider>;
}
