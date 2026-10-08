import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

export const testPassword = 'imposter-test-password-only';
export class DatabaseFixture {
  readonly db = new PGlite();
  private server?: Server;
  url = '';
  outage = false;
  dropBatchReplies = 0;
  calls = 0;
  batchWrites = 0;
  constructor(readonly latencyMs = 75) {}
  async start() {
    await this.db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
    await this.db.exec(await readFile('supabase_schema.sql', 'utf8'));
    this.server = createServer(async (request, response) => {
      await new Promise(resolve => setTimeout(resolve, this.latencyMs));
      if (this.outage) { response.writeHead(503).end(JSON.stringify({ message: 'Simulated outage', code: 'OUTAGE' })); return; }
      this.calls++;
      response.setHeader('Content-Type', 'application/json');
      try {
        const url = new URL(request.url!, 'http://localhost');
        if (url.pathname === '/rest/v1/game_runtime') {
          const { rows } = await this.db.query("SELECT version,state FROM public.game_runtime WHERE id='main'");
          response.end(JSON.stringify(rows[0])); return;
        }
        if (['/rest/v1/game_teams', '/rest/v1/teams', '/rest/v1/round_plans'].includes(url.pathname)) { response.end('[]'); return; }
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = JSON.parse(Buffer.concat(chunks).toString());
        let sql: string; let parameters: unknown[];
        switch (url.pathname) {
          case '/rest/v1/rpc/imposter_game_readiness':
            sql = 'SELECT public.imposter_game_readiness() AS result'; parameters = []; break;
          case '/rest/v1/rpc/imposter_commit_game_state':
            sql = 'SELECT public.imposter_commit_game_state($1,$2::jsonb,$3::uuid,$4,$5) AS result';
            parameters = [body.p_expected_version, body.p_next_state ? JSON.stringify(body.p_next_state) : null, body.p_request_id, body.p_actor_key, body.p_fingerprint]; break;
          case '/rest/v1/rpc/imposter_inspect_game_commands':
            sql = 'SELECT public.imposter_inspect_game_commands($1::jsonb) AS result'; parameters = [JSON.stringify(body.p_commands)]; break;
          case '/rest/v1/rpc/imposter_commit_game_batch':
            sql = 'SELECT public.imposter_commit_game_batch($1,$2::jsonb,$3::jsonb) AS result';
            parameters = [body.p_expected_version, JSON.stringify(body.p_next_state), JSON.stringify(body.p_commands)]; break;
          default: throw new Error('Unsupported fixture request');
        }
        const { rows } = await this.db.query<{ result: { applied?: boolean } }>(sql, parameters);
        if (url.pathname.endsWith('commit_game_batch') && rows[0].result.applied) {
          this.batchWrites++;
          if (this.dropBatchReplies > 0) { this.dropBatchReplies--; response.destroy(); return; }
        }
        response.end(JSON.stringify(rows[0].result));
      } catch (error) { response.writeHead(400).end(JSON.stringify({ message: error instanceof Error ? error.message : 'Fixture error', code: 'P0001' })); }
    });
    this.server.listen(0, '127.0.0.1'); await once(this.server, 'listening');
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop() { if (this.server) { this.server.closeAllConnections(); await new Promise<void>(resolve => this.server!.close(() => resolve())); } await this.db.close(); }
}

async function freePort(): Promise<number> {
  const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as AddressInfo).port; await new Promise<void>(resolve => server.close(() => resolve())); return port;
}
export class TestEnvironment {
  readonly database: DatabaseFixture;
  readonly urls: string[] = [];
  private processes: ChildProcess[] = [];
  private ports: number[] = [];
  private logs: string[] = [];
  constructor(latencyMs = 75) { this.database = new DatabaseFixture(latencyMs); }
  private async launch(index: number) {
    const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(this.ports[index])], {
      cwd: process.cwd(), env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', SUPABASE_URL: this.database.url,
        SUPABASE_SERVICE_ROLE_KEY: 'fixture-key-only', ADMIN_PASSWORD: testPassword, SESSION_SECRET: 'fixture-session-secret-only-at-least-32-characters' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.processes[index] = child; this.logs[index] = '';
    const record = (data: Buffer) => { this.logs[index] = (this.logs[index] + data.toString()).slice(-6000); };
    child.stdout!.on('data', record); child.stderr!.on('data', record);
    this.urls[index] = `http://127.0.0.1:${this.ports[index]}`;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { if ((await fetch(`${this.urls[index]}/api/game`)).ok) return; } catch { /* Wait for startup. */ }
      if (child.exitCode !== null) throw new Error(this.logs[index]);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`App did not become ready: ${this.logs[index]}`);
  }
  async start(count = 2) {
    await this.database.start();
    for (let i = 0; i < count; i++) { this.ports.push(await freePort()); await this.launch(i); }
  }
  async restart(index: number) { const child = this.processes[index]; child.kill('SIGTERM'); await once(child, 'exit'); await this.launch(index); }
  async stop() {
    await Promise.all(this.processes.filter(p => p.exitCode === null && p.signalCode === null).map(async child => { child.kill('SIGTERM'); await once(child, 'exit'); }));
    await this.database.stop();
  }
}
