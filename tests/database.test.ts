import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { FileStorage, GameRepository, type StateStorage, type Snapshot, type CommandReceipt, type Inspection } from '../src/lib/game-repository.server';
import { type GameState } from '../src/lib/game-model';
import { SUPABASE_SQL_SCHEMA } from '../src/lib/database-schema';
import { host } from './fixtures';

export async function database() {
  const db = new PGlite();
  await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
  await db.exec(await readFile('supabase_schema.sql', 'utf8'));
  return db;
}
class PgStorage implements StateStorage {
  constructor(private db: PGlite) {}
  async read(): Promise<Snapshot | null> {
    const { rows } = await this.db.query<{ version: number; state: GameState | null }>("SELECT version,state FROM public.game_runtime WHERE id='main'");
    return rows[0].state ? { version: Number(rows[0].version), state: rows[0].state } : null;
  }
  async commit(version: number, state: GameState | null, requestId: string, actorKey: string, fingerprint: string) {
    const result = await this.db.query<{ result: { version: number; state: GameState | null; applied: boolean; duplicate: boolean } }>('SELECT public.imposter_commit_game_state($1,$2::jsonb,$3::uuid,$4,$5) AS result', [version, state ? JSON.stringify(state) : null, requestId, actorKey, fingerprint]);
    return result.rows[0].result;
  }
  async inspect(commands: CommandReceipt[]): Promise<Inspection> {
    const { rows } = await this.db.query<{ result: Inspection }>('SELECT public.imposter_inspect_game_commands($1::jsonb) AS result', [JSON.stringify(commands)]);
    return rows[0].result;
  }
  async commitBatch(version: number, state: GameState, commands: CommandReceipt[]) {
    const { rows } = await this.db.query<{ result: { version: number; state: GameState; applied: boolean; duplicate: boolean } }>('SELECT public.imposter_commit_game_batch($1,$2::jsonb,$3::jsonb) AS result', [version, JSON.stringify(state), JSON.stringify(commands)]);
    return rows[0].result;
  }
}

test('checked-in schema and host SQL modal are identical', async () => { assert.equal(SUPABASE_SQL_SCHEMA, await readFile('supabase_schema.sql', 'utf8')); });
test('100 concurrent joins across two server repositories persist without lost players', async () => {
  const db = await database();
  try {
    const storage = new PgStorage(db); const servers = [new GameRepository(storage), new GameRepository(storage)];
    const initial = await servers[0].read();
    await servers[0].execute(randomUUID(), initial.state.gameId, { type: 'setNumTeams', count: 16 }, host);
    const state = (await storage.read())!.state;
    const joins = Array.from({ length: 100 }, (_, i) => {
      const team = state.generatedTeams[i % 16];
      return servers[i % 2].execute(randomUUID(), state.gameId, { type: 'join', teamNumber: team.teamNumber, code: team.teamCode, deviceId: randomUUID() }, { role: 'public' });
    });
    await Promise.all(joins);
    const saved = (await storage.read())!;
    assert.equal(saved.state.participants.length, 100);
    assert.equal(new Set(saved.state.participants.map(p => p.id)).size, 100);
    assert.equal((await servers[0].read(true)).state.participants.length, 100);
    assert.equal((await new GameRepository(storage).read()).state.participants.length, 100);
  } finally { await db.close(); }
});
test('PostgreSQL rejects stale writes and deduplicates commands even after a process restart', async () => {
  const db = await database();
  try {
    const storage = new PgStorage(db); const repository = new GameRepository(storage);
    const original = await repository.read(); const requestId = randomUUID();
    const action = { type: 'setNumTeams' as const, count: 8 };
    const first = await repository.execute(requestId, original.state.gameId, action, host);
    const restarted = new GameRepository(storage);
    const duplicate = await restarted.execute(requestId, original.state.gameId, action, host);
    assert.equal(duplicate.version, first.version); assert.equal(duplicate.state.numTeams, 8);
    const stale = await storage.commit(original.version, original.state, randomUUID(), 'admin:admin', 'stale');
    assert.equal(stale.applied, false); assert.equal(stale.state!.numTeams, 8);
    await assert.rejects(() => restarted.execute(requestId, original.state.gameId, { type: 'setNumTeams', count: 9 }, host), /Request ID reused/);
    const resetId = randomUUID();
    const reset = await restarted.execute(resetId, original.state.gameId, { type: 'resetGame' }, host);
    const repeatedReset = await restarted.execute(resetId, original.state.gameId, { type: 'resetGame' }, host);
    assert.equal(repeatedReset.state.gameId, reset.state.gameId);
    assert.equal(repeatedReset.version, reset.version);
  } finally { await db.close(); }
});
test('anonymous database clients cannot read secret state or invoke the write RPC', async () => {
  const db = await database();
  try {
    await db.exec('SET ROLE anon');
    await assert.rejects(() => db.query('SELECT * FROM public.game_runtime'), /permission denied/);
    await assert.rejects(() => db.query("SELECT public.imposter_commit_game_state(0,NULL,$1,'public','test')", [randomUUID()]), /permission denied/);
    await assert.rejects(() => db.query("SELECT public.imposter_inspect_game_commands('[]'::jsonb)"), /permission denied/);
    await assert.rejects(() => db.query("SELECT public.imposter_commit_game_batch(0,'{}'::jsonb,'[]'::jsonb)"), /permission denied/);
    await assert.rejects(() => db.query('SELECT public.imposter_game_readiness()'), /permission denied/);
    await assert.rejects(() => db.query('SELECT * FROM public.game_teams'), /permission denied/);
    await assert.rejects(() => db.query('SELECT * FROM public.round_plans'), /permission denied/);
    await db.exec('RESET ROLE');
    await db.exec('SET ROLE service_role');
    assert.equal((await db.query('SELECT * FROM public.game_runtime')).rows.length, 1);
  } finally { await db.close(); }
});
test('rerunning the migration preserves the saved game and command receipts', async () => {
  const db = await database();
  try {
    const repository = new GameRepository(new PgStorage(db));
    const initial = await repository.read();
    const saved = await repository.execute(randomUUID(), initial.state.gameId, { type: 'setNumTeams', count: 10 }, host);
    await db.exec(await readFile('supabase/migrations/202610070001_reliable_game_state.sql', 'utf8'));
    await db.exec(await readFile('supabase/migrations/202610080001_hosting_readiness.sql', 'utf8'));
    const after = await new GameRepository(new PgStorage(db)).read();
    assert.equal(after.version, saved.version); assert.deepEqual(after.state, saved.state);
  } finally { await db.close(); }
});
test('readiness is read-only and detects partial migrations, missing records and privileges', async () => {
  const db = await database();
  const readiness = async () => (await db.query<{ result: { ready: boolean; issues: string[] } }>('SELECT public.imposter_game_readiness() AS result')).rows[0].result;
  try {
    // An empty database is ready to initialize, but health must never initialize it.
    await db.exec('SET ROLE service_role');
    assert.deepEqual((await readiness()).issues, []);
    assert.equal((await readiness()).ready, true);
    assert.equal((await db.query<{ state: null }>('SELECT state FROM public.game_runtime')).rows[0].state, null);
    assert.equal((await db.query('SELECT * FROM public.game_runtime_commands')).rows.length, 0);
    await db.exec('RESET ROLE');
    await db.exec('DROP FUNCTION public.imposter_commit_game_batch(bigint,jsonb,jsonb)');
    assert.deepEqual((await readiness()).issues, ['MISSING_FUNCTION:imposter_commit_game_batch']);
    await db.exec(await readFile('supabase_schema.sql', 'utf8'));
    await db.exec('REVOKE EXECUTE ON FUNCTION public.imposter_commit_game_state(bigint,jsonb,uuid,text,text) FROM service_role');
    assert.deepEqual((await readiness()).issues, ['MISSING_FUNCTION_PERMISSION:imposter_commit_game_state']);
    await db.exec('GRANT EXECUTE ON FUNCTION public.imposter_commit_game_state(bigint,jsonb,uuid,text,text) TO service_role');
    await db.exec('REVOKE UPDATE ON public.game_runtime_commands FROM service_role');
    assert.deepEqual((await readiness()).issues, ['MISSING_TABLE_PERMISSION:game_runtime_commands']);
    await db.exec('GRANT UPDATE ON public.game_runtime_commands TO service_role');
    await db.exec("DELETE FROM public.game_runtime WHERE id='main'");
    assert.deepEqual((await readiness()).issues, ['MISSING_OR_INVALID_RUNTIME_ROW']);
    await db.exec('DROP TABLE public.game_runtime_commands');
    assert.ok((await readiness()).issues.includes('MISSING_TABLE:game_runtime_commands'));
  } finally { await db.close(); }
});
test('local development persistence survives a server restart and repeated commands', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'imposter-state-'));
  try {
    const storage = new FileStorage(path.join(directory, 'runtime.json')); const repository = new GameRepository(storage);
    const initial = await repository.read(); const id = randomUUID();
    await repository.execute(id, initial.state.gameId, { type: 'setNumTeams', count: 12 }, host);
    const restarted = new GameRepository(new FileStorage(path.join(directory, 'runtime.json')));
    assert.equal((await restarted.read()).state.numTeams, 12);
    const duplicate = await restarted.execute(id, initial.state.gameId, { type: 'setNumTeams', count: 12 }, host);
    assert.equal(duplicate.version, 2);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
