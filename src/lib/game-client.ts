import type { GameAction } from './game-engine';
import { EMPTY_GAME_STATE, type GameState } from './game-model';
import { withRequestTimeout } from './request-timeout';

export interface PlayerSession { id: string; teamNumber: number; gameId: string }
export interface GameView {
  state: GameState; session: PlayerSession | null; ready: boolean;
  connection: 'connecting' | 'connected' | 'reconnecting'; error: string | null;
}
interface GameResponse { version: number; state: GameState; session: PlayerSession | null; serverTime: number }
export const EMPTY_GAME_VIEW: GameView = { state: EMPTY_GAME_STATE, session: null, ready: false, connection: 'connecting', error: null };

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Phones visiting an HTTP LAN address may lack randomUUID, even though
  // getRandomValues is available. Preserve the same strong device identity.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class GameClient {
  private view: GameView = EMPTY_GAME_VIEW;
  private canonical: GameState = EMPTY_GAME_STATE;
  private version = -1;
  private etag: string | null = null;
  private serverOffset = 0;
  private listeners = new Set<() => void>();
  private polling: ReturnType<typeof setTimeout> | undefined;
  private ticker: ReturnType<typeof setInterval> | undefined;
  private active = false;
  private generation = 0;
  private refreshing: Promise<void> | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private optimistic = new Map<string, GameAction>();
  constructor(readonly audience: string, private fetcher: typeof fetch = (...args) => fetch(...args)) {}
  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(patch: Partial<GameView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach(listener => listener());
  }
  clearError = () => this.publish({ error: null });
  private renderState(): GameState {
    let state = this.canonical;
    for (const action of this.optimistic.values()) {
      if (action.type === 'updateTeamCode') state = { ...state, generatedTeams: state.generatedTeams.map(t => t.teamNumber === action.teamNumber ? { ...t, teamCode: action.code } : t) };
      if (action.type === 'updateRoundPlanItem') state = { ...state, roundPlans: state.roundPlans.map((p, i) => i === action.index ? { ...p, ...action.update } : p) };
    }
    if (state.timerIsRunning && state.timerEndsAt !== null) {
      const remaining = Math.max(0, Math.ceil((state.timerEndsAt - Date.now() - this.serverOffset) / 1000));
      state = { ...state, timerRemaining: remaining, timerIsRunning: remaining > 0, timerFinished: remaining === 0 };
    }
    return state;
  }
  private accept(data: GameResponse, etag: string | null) {
    if (data.version < this.version) return;
    this.version = data.version;
    this.canonical = data.state;
    this.etag = etag;
    this.publish({ state: this.renderState(), session: data.session, ready: true, connection: 'connected' });
  }
  refresh = async (): Promise<void> => {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const started = Date.now();
      try {
        await withRequestTimeout(async signal => {
          const response = await this.fetcher(`/api/game?audience=${this.audience}`, {
            cache: 'no-store', headers: this.etag ? { 'If-None-Match': this.etag } : {}, signal,
          });
          if (response.status !== 304 && !response.ok) throw new Error('Connection interrupted. Reconnecting automatically.');
          const serverTime = Number(response.headers.get('X-Server-Time'));
          if (serverTime) this.serverOffset = serverTime - (started + Date.now()) / 2;
          if (response.status === 304) { this.publish({ connection: 'connected', state: this.renderState() }); return; }
          this.accept(await response.json() as GameResponse, response.headers.get('ETag'));
        });
      } catch {
        this.publish({ connection: 'reconnecting' });
      }
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  };
  start() {
    this.stop();
    if (typeof window !== 'undefined') {
      for (const name of ['localStorage', 'sessionStorage'] as const) {
        try {
          window[name].removeItem('imposter_game_state_v2');
          window[name].removeItem('imposter-team');
        } catch { /* Cookies and the live snapshot also work without Web Storage. */ }
      }
    }
    this.active = true;
    const generation = ++this.generation;
    const poll = async () => {
      await this.refresh();
      if (this.active && this.generation === generation) this.polling = setTimeout(poll, 1000 + Math.random() * 500);
    };
    void poll();
    this.ticker = setInterval(() => {
      const state = this.renderState();
      if (state.timerRemaining !== this.view.state.timerRemaining || state.timerIsRunning !== this.view.state.timerIsRunning) this.publish({ state });
    }, 250);
  }
  stop() { this.active = false; this.generation++; clearTimeout(this.polling); clearInterval(this.ticker); }
  waitForPending = async () => { await this.tail; };
  send = (action: GameAction): Promise<void> => {
    const requestId = uuid();
    const gameId = this.canonical.gameId;
    if (action.type === 'updateTeamCode' || action.type === 'updateRoundPlanItem') {
      this.optimistic.set(requestId, action);
      this.publish({ state: this.renderState() });
    }
    const operation = async () => {
      this.publish({ error: null });
      try {
        if (!gameId) throw new Error('Please wait for the game to connect.');
        const body = JSON.stringify({ requestId, gameId, action });
        let lastError: unknown;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            await withRequestTimeout(async signal => {
              const response = await this.fetcher('/api/game', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal });
              const data = await response.json();
              if (!response.ok) {
                if (response.status < 500) throw Object.assign(new Error(data.error || 'Action rejected.'), { permanent: true });
                throw new Error(data.error || 'The game server is unavailable. Please retry.');
              }
              this.optimistic.delete(requestId);
              this.accept(data as GameResponse, response.headers.get('ETag'));
            });
            return;
          } catch (error) {
            lastError = error;
            if ((error as { permanent?: boolean }).permanent || attempt === 3) throw error;
            this.publish({ connection: 'reconnecting' });
            await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
          }
        }
        throw lastError;
      } catch (error) {
        this.optimistic.delete(requestId);
        const message = error instanceof Error ? error.message : 'Could not save your action. Please retry.';
        this.publish({ state: this.renderState(), error: message });
        throw new Error(message);
      }
    };
    const result = this.tail.then(operation, operation);
    this.tail = result.catch(() => {});
    return result;
  };
}

const clients = new Map<string, GameClient>();
export function getGameClient(audience: string): GameClient {
  let client = clients.get(audience);
  if (!client) { client = new GameClient(audience); clients.set(audience, client); }
  return client;
}
let memoryDeviceId: string | undefined;
export function getDeviceId(): string {
  for (const storageName of ['localStorage', 'sessionStorage'] as const) {
    try {
      const saved = window[storageName].getItem('imposter-device-v3');
      if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)) return saved.toLowerCase();
    } catch { /* Continue with the other storage or in-memory ID. */ }
  }
  const id = memoryDeviceId ??= uuid();
  for (const storageName of ['localStorage', 'sessionStorage'] as const) {
    try { window[storageName].setItem('imposter-device-v3', id); } catch { /* The accepted session also has an HttpOnly cookie. */ }
  }
  return id;
}
