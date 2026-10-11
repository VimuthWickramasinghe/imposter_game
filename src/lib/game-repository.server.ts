import { createInitialState } from './game-initial.server';
import { createHash, randomUUID, randomInt } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type SupabaseClient } from '@supabase/supabase-js';
import { runtimeConfiguration, serverSupabase } from './runtime-config.server';
import { actionSchema, applyGameAction, GameError, type Actor, type GameAction } from './game-engine';
import { type GameState, type GeneratedTeam } from './game-model';

export interface Snapshot { version: number; state: GameState }
type CommitResult = { version: number; state: GameState | null; applied: boolean; duplicate: boolean };
export interface CommandReceipt { requestId: string; actorKey: string; fingerprint: string }
export interface Inspection extends Snapshot { receipts: Record<string, string> }
function receiptKey(command: CommandReceipt) { return `${command.actorKey}:${command.requestId}`; }
export interface StateStorage {
  read(): Promise<Snapshot | null>;
  commit(version: number, state: GameState | null, requestId: string, actorKey: string, fingerprint: string): Promise<CommitResult>;
  inspect(commands: CommandReceipt[]): Promise<Inspection>;
  commitBatch(version: number, state: GameState, commands: CommandReceipt[]): Promise<CommitResult>;
  seed?(): Promise<GameState>;
}

export class SupabaseStorage implements StateStorage {
  constructor(private client: SupabaseClient) {}
  async read(): Promise<Snapshot | null> {
    const { data, error } = await this.client.from('game_runtime').select('version,state').eq('id', 'main').single();
    if (error) throw new Error(`Game database unavailable (${error.code}). Apply the reliability migration and check server credentials.`);
    return data?.state ? { version: Number(data.version), state: data.state as GameState } : null;
  }
  async commit(version: number, state: GameState | null, requestId: string, actorKey: string, fingerprint: string): Promise<CommitResult> {
    const { data, error } = await this.client.rpc('imposter_commit_game_state', {
      p_expected_version: version, p_next_state: state, p_request_id: requestId, p_actor_key: actorKey, p_fingerprint: fingerprint,
    });
    if (error) {
      if (error.message.includes('Request ID reused')) throw new GameError('Request ID reused for a different action.', 409);
      throw new Error(`Game save failed (${error.code}).`);
    }
    return { ...data, version: Number(data.version) } as CommitResult;
  }
  async seed(): Promise<GameState> {
    let result = await this.client.from('game_teams').select('*').order('team_number');
    if (result.error?.code === 'PGRST205' || result.error?.code === '42P01') result = await this.client.from('teams').select('*').order('team_number');
    if (result.error && !['PGRST205', '42P01'].includes(result.error.code)) throw new Error(`Cannot import existing table setup (${result.error.code}).`);
    let teams: GeneratedTeam[] | undefined;
    if (result.data?.length) {
      const imported = actionSchema.safeParse({ type: 'setGeneratedTeams', teams: result.data.map(t => ({
        teamNumber: t.team_number, teamCode: typeof t.team_code === 'string' ? t.team_code.trim().toUpperCase() : t.team_code,
        teamName: t.team_name, pairedWithTeam: t.paired_with_team ?? undefined,
      })) });
      if (!imported.success || imported.data.type !== 'setGeneratedTeams' ||
          new Set(imported.data.teams.map(t => t.teamNumber)).size !== imported.data.teams.length ||
          new Set(imported.data.teams.map(t => t.teamCode)).size !== imported.data.teams.length) {
        throw new Error('Cannot import existing table setup. Use 2–20 unique table numbers within 1–20, unique four-letter codes and names of 1–100 characters. Correct game_teams (or teams) in Supabase and retry; no saved rows were changed.');
      }
      teams = imported.data.teams;
    }
    const state = createInitialState(randomUUID(), teams);
    const plans = await this.client.from('round_plans').select('*').order('round_number');
    if (plans.error && !['PGRST205', '42P01'].includes(plans.error.code)) throw new Error(`Cannot import existing round plans (${plans.error.code}).`);
    if (plans.data?.length) {
      const imported = actionSchema.safeParse({ type: 'setRoundPlans', plans: plans.data.map((p, index) => ({
        // Old round rows can have gaps after deletion; array order is the order
        // played. Keep the words/hints and give each imported slot its actual number.
        roundNumber: index + 1, word: p.word, hint: p.hint, numImposters: p.num_imposters ?? 1,
      })) });
      if (!imported.success || imported.data.type !== 'setRoundPlans' ||
          plans.data.some(p => !Number.isInteger(p.round_number) || p.round_number < 1) ||
          new Set(plans.data.map(p => p.round_number)).size !== plans.data.length) {
        throw new Error('Cannot import existing round plans. Use 1–10 rounds, positive unique round numbers, words of 1–100 characters, hints of 1–500 characters and 1–15 imposters. Correct round_plans in Supabase and retry; no saved rows were changed.');
      }
      state.roundPlans = imported.data.plans;
      state.totalRounds = state.roundPlans.length;
    }
    return state;
  }
  async inspect(commands: CommandReceipt[]): Promise<Inspection> {
    const { data, error } = await this.client.rpc('imposter_inspect_game_commands', { p_commands: commands });
    if (error) throw new Error(`Game database unavailable (${error.code}).`);
    return { ...data, version: Number(data.version) } as Inspection;
  }
  async commitBatch(version: number, state: GameState, commands: CommandReceipt[]): Promise<CommitResult> {
    const { data, error } = await this.client.rpc('imposter_commit_game_batch', { p_expected_version: version, p_next_state: state, p_commands: commands });
    if (error) throw new Error(`Game batch save failed (${error.code}).`);
    return { ...data, version: Number(data.version) } as CommitResult;
  }
}

interface FileData extends Snapshot { commands: Record<string, string> }
// Development-only persistence. Cloud Run must use shared Supabase storage.
export class FileStorage implements StateStorage {
  constructor(private filename: string) {}
  private async load(): Promise<FileData | null> {
    try { return JSON.parse(await readFile(this.filename, 'utf8')) as FileData; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  }
  async read() { const data = await this.load(); return data ? { version: data.version, state: data.state } : null; }
  async commit(version: number, state: GameState | null, requestId: string, actorKey: string, fingerprint: string): Promise<CommitResult> {
    const data = await this.load();
    const key = `${actorKey}:${requestId}`;
    if (data?.commands[key]) {
      if (data.commands[key] !== fingerprint) throw new GameError('Request ID reused for a different action.', 409);
      return { version: data.version, state: data.state, applied: true, duplicate: true };
    }
    if (!state || (data?.version ?? 0) !== version) return { version: data?.version ?? 0, state: data?.state ?? null, applied: false, duplicate: false };
    const next: FileData = { version: version + 1, state, commands: { ...data?.commands, [key]: fingerprint } };
    await mkdir(path.dirname(this.filename), { recursive: true });
    const temporary = `${this.filename}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(next), { mode: 0o600 });
    await rename(temporary, this.filename);
    return { ...next, applied: true, duplicate: false };
  }
  async inspect(commands: CommandReceipt[]): Promise<Inspection> {
    const data = await this.load();
    if (!data) throw new Error('Game state is missing.');
    return { version: data.version, state: data.state, receipts: Object.fromEntries(commands.filter(c => data.commands[receiptKey(c)]).map(c => [receiptKey(c), data.commands[receiptKey(c)]])) };
  }
  async commitBatch(version: number, state: GameState, commands: CommandReceipt[]): Promise<CommitResult> {
    const data = await this.load();
    if (!data) throw new Error('Game state is missing.');
    if (data.version !== version || commands.some(c => data.commands[receiptKey(c)])) return { ...data, applied: false, duplicate: false };
    const next: FileData = { version: version + commands.length, state, commands: { ...data.commands, ...Object.fromEntries(commands.map(c => [receiptKey(c), c.fingerprint])) } };
    const temporary = `${this.filename}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(next), { mode: 0o600 });
    await rename(temporary, this.filename);
    return { ...next, applied: true, duplicate: false };
  }
}

interface PendingCommand extends CommandReceipt {
  gameId: string; action: GameAction; actor: Actor;
  resolve: (snapshot: Snapshot) => void; reject: (error: unknown) => void;
}

export class GameRepository {
  private tail: Promise<unknown> = Promise.resolve();
  private cached: Snapshot | null = null;
  private cachedAt = 0;
  private reading: Promise<Snapshot> | null = null;
  private pending: PendingCommand[] = [];
  private batchTimer: ReturnType<typeof setTimeout> | undefined;
  constructor(private storage: StateStorage) {}
  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation, operation);
    this.tail = result.catch(() => {});
    return result;
  }
  private remember(snapshot: Snapshot): Snapshot {
    if (!this.cached || snapshot.version >= this.cached.version) { this.cached = snapshot; this.cachedAt = Date.now(); }
    return snapshot;
  }
  private async initialize(): Promise<Snapshot> {
    const saved = await this.storage.read();
    if (saved) return this.remember(saved);
    const initial = await this.storage.seed?.() ?? createInitialState(randomUUID());
    const committed = await this.storage.commit(0, initial, randomUUID(), 'system', 'initialize');
    if (!committed.state) throw new Error('Could not initialize the game database.');
    return this.remember({ version: committed.version, state: committed.state });
  }
  async read(fresh = false): Promise<Snapshot> {
    if (!fresh && this.cached && Date.now() - this.cachedAt < 500) return this.cached;
    if (!this.reading) this.reading = this.serialize(() => this.initialize()).finally(() => { this.reading = null; });
    return this.reading;
  }
  async execute(requestId: string, gameId: string, action: GameAction, actor: Actor): Promise<Snapshot> {
    const actorKey = action.type === 'join' ? `join:${action.deviceId}` : actor.role === 'admin' ? `admin:${actor.username}` : actor.role === 'player' ? `player:${actor.id}` : 'public';
    const fingerprint = createHash('sha256').update(JSON.stringify({ gameId, action })).digest('hex');
    return new Promise((resolve, reject) => {
      this.pending.push({ requestId, gameId, action, actor, actorKey, fingerprint, resolve, reject });
      if (!this.batchTimer) this.batchTimer = setTimeout(() => {
        this.batchTimer = undefined;
        const batch = this.pending.splice(0);
        void this.serialize(() => this.flush(batch)).catch(error => batch.forEach(c => c.reject(error)));
      }, 20);
    });
  }
  private async flush(batch: PendingCommand[]): Promise<void> {
    if (!this.cached) await this.initialize();
    const unique = [...new Map(batch.map(c => [receiptKey(c), c])).values()];
    for (let attempt = 0; attempt < 30; attempt++) {
      const current = await this.storage.inspect(unique);
      let next = current.state;
      const applied: CommandReceipt[] = [];
      const errors = new Map<PendingCommand, unknown>();
      const seen = new Map(Object.entries(current.receipts));
      for (const command of batch) {
        const previous = seen.get(receiptKey(command));
        if (previous) {
          if (previous !== command.fingerprint) errors.set(command, new GameError('Request ID reused for a different action.', 409));
          continue;
        }
        try {
          if (command.gameId !== next.gameId) throw new GameError('The host reset this game. Please join again.', 409);
          next = applyGameAction(next, command.action, command.actor);
          applied.push({ requestId: command.requestId, actorKey: command.actorKey, fingerprint: command.fingerprint });
          seen.set(receiptKey(command), command.fingerprint);
        } catch (error) { errors.set(command, error); }
      }
      const committed = applied.length ? await this.storage.commitBatch(current.version, next, applied) : { ...current, applied: true };
      if (committed.applied && committed.state) {
        const snapshot = this.remember({ version: committed.version, state: committed.state });
        batch.forEach(c => errors.has(c) ? c.reject(errors.get(c)) : c.resolve(snapshot));
        return;
      }
      // Another server committed first. Re-read receipts and replay the batch
      // against its state. No stale client or instance can replace that state.
      await new Promise(resolve => setTimeout(resolve, Math.min(100, 5 * (attempt + 1)) + randomInt(20)));
    }
    throw new GameError('The room is busy. Please retry your action.', 503);
  }
}

let repository: GameRepository | undefined;
export function getGameRepository(): GameRepository {
  if (repository) return repository;
  const { storage } = runtimeConfiguration();
  if (storage.mode === 'supabase') {
    repository = new GameRepository(new SupabaseStorage(serverSupabase(storage)));
  } else {
    repository = new GameRepository(new FileStorage(process.env.GAME_DATA_FILE || path.join(process.cwd(), '.imposter-data/runtime.json')));
  }
  return repository;
}
