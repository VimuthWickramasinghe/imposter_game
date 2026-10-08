import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GameState } from '../src/lib/game-model';
import { DatabaseFixture, testPassword } from './helpers/environment';

type GamePayload = { version: number; state: GameState; session: { id: string; teamNumber: number; gameId: string } | null };
type RunningServer = { child: ChildProcess; url: string; logs: () => string };
const fixture = new DatabaseFixture(0);
const processes: ChildProcess[] = [];
let stage = '';

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

async function launch(overrides: Record<string, string | undefined> = {}): Promise<RunningServer> {
  const port = await freePort();
  // Do not inherit local .env or real cloud/database credentials into the artifact.
  const environment: NodeJS.ProcessEnv = {
    NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', K_SERVICE: 'imposter-hosting-fixture',
    PORT: String(port), HOSTNAME: '0.0.0.0', SUPABASE_URL: fixture.url,
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-key-only', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: testPassword,
    SESSION_SECRET: 'fixture-session-secret-only-at-least-32-characters', ...overrides,
  };
  const child = spawn(process.execPath, ['server.js'], { cwd: stage, env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
  processes.push(child);
  let output = '';
  const record = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-8000); };
  child.stdout!.on('data', record); child.stderr!.on('data', record);
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Standalone server exited: ${output}`);
    try {
      // A safe 503 is also a running process; deployment checks inspect its body.
      const response = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (response.status === 200 || response.status === 503) return { child, url, logs: () => output };
    } catch { /* Wait until the standalone entrypoint has bound PORT. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Standalone server did not listen on PORT: ${output}`);
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const force = setTimeout(() => child.kill('SIGKILL'), 5000);
  force.unref();
  try { await exited; } finally { clearTimeout(force); }
}

async function storedGame() {
  const { rows } = await fixture.db.query<{ version: number; state: GameState | null; receipts: number }>(
    "SELECT version,state,(SELECT count(*)::integer FROM public.game_runtime_commands) AS receipts FROM public.game_runtime WHERE id='main'",
  );
  return rows[0];
}

async function jsonResponse<T>(response: Response, status = 200): Promise<T> {
  const body = await response.text();
  assert.equal(response.status, status, body);
  return JSON.parse(body) as T;
}

function requestThroughProxy(url: string, body?: string): Promise<Response> {
  // Node 22 fetch overwrites Host with the connection address. Native HTTP can
  // reproduce the headers Cloud Run forwards to a localhost-bound container.
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: body ? 'POST' : 'GET', headers: {
      Host: 'event.example.org', 'X-Forwarded-Proto': 'https', Origin: 'https://event.example.org',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    } }, response => {
      response.setEncoding('utf8');
      let data = '';
      response.on('data', chunk => { data += chunk; });
      response.once('error', reject);
      response.once('end', () => {
        const headers = new Headers();
        for (let i = 0; i < response.rawHeaders.length; i += 2) headers.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
        resolve(new Response(data, { status: response.statusCode, headers }));
      });
    });
    request.once('error', reject);
    request.setTimeout(5000, () => request.destroy(new Error('Proxy fixture request timed out.')));
    request.end(body);
  });
}

async function run() {
  try {
    await readFile('.next/standalone/server.js');
    stage = await mkdtemp(join(tmpdir(), 'imposter-hosting-'));
    // Match the Docker runner layout, rather than running the development checkout.
    await cp('.next/standalone', stage, { recursive: true, verbatimSymlinks: true });
    await cp('public', join(stage, 'public'), { recursive: true });
    await cp('.next/static', join(stage, '.next/static'), { recursive: true });
    // Next may trace dotenv files. They must never affect this isolated fixture.
    await Promise.all(['.env', '.env.local', '.env.production', '.env.production.local'].map(name => rm(join(stage, name), { force: true })));
    await fixture.start();
    const beforeHealth = await storedGame();
    assert.equal(beforeHealth.state, null);
    assert.equal(beforeHealth.receipts, 0);
    const server = await launch();
    const health = await jsonResponse<{ status: string; storage: string; checks: string[]; issues: unknown[] }>(await fetch(`${server.url}/api/health`));
    assert.equal(health.status, 'ready');
    assert.equal(health.storage, 'supabase');
    assert.deepEqual(health.issues, []);
    assert.ok(health.checks.includes('configuration'));
    assert.deepEqual(await storedGame(), beforeHealth, 'Readiness must not seed state, add receipts or change a version.');
    console.log('PASS: standalone entrypoint listens on Cloud Run PORT and readiness inspects the database without writing.');

    const initial = await jsonResponse<GamePayload>(await fetch(`${server.url}/api/game`));
    assert.equal(initial.state.phase, 'setup');
    assert.ok(initial.state.gameId);
    assert.ok((await storedGame()).state, 'The game API must initialize durable state.');
    const login = await fetch(`${server.url}/api/session`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: server.url },
      body: JSON.stringify({ username: 'admin', password: testPassword }),
    });
    await jsonResponse(login);
    const hostCookie = login.headers.get('set-cookie')!;
    assert.match(hostCookie, /HttpOnly/i);
    const host = await jsonResponse<GamePayload>(await fetch(`${server.url}/api/game?audience=admin`, { headers: { Cookie: hostCookie.split(';')[0] } }));
    assert.equal(host.state.isAdminLoggedIn, true);
    assert.equal(host.state.generatedTeams.length, 4);

    const proxyLogin = await requestThroughProxy(`${server.url}/api/session`, JSON.stringify({ username: 'admin', password: testPassword }));
    await jsonResponse(proxyLogin);
    assert.match(proxyLogin.headers.get('set-cookie')!, /(?:^|;)\s*Secure(?:;|$)/i);
    const config = await jsonResponse<{ loginUrl: string; storage: string }>(await requestThroughProxy(`${server.url}/api/config`));
    assert.equal(config.loginUrl, 'https://event.example.org');
    assert.equal(config.storage, 'supabase');
    console.log('PASS: host sign-in, signed cookies and runtime domain discovery work through a Cloud Run HTTPS proxy.');

    const html = await Promise.all(['/', '/admin', '/display', '/participants'].map(async path => {
      const response = await fetch(`${server.url}${path}`);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get('content-type') || '', /text\/html/);
      return response.text();
    }));
    const assets = new Set(html.flatMap(page => [...page.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+)[^"]*"/g)].map(match => match[1])));
    assert.ok(assets.size > 0, 'Production pages should reference their compiled assets.');
    const fontUrls = new Set<string>();
    for (const path of assets) {
      const response = await fetch(`${server.url}${path}`);
      assert.equal(response.status, 200, `Missing standalone asset: ${path}`);
      if (path.endsWith('.css')) {
        const css = await response.text();
        assert.doesNotMatch(css, /fonts\.(?:googleapis|gstatic)\.com/);
        for (const match of css.matchAll(/url\(["']?([^\s"'()]+\.woff2)["']?\)/g)) {
          const url = new URL(match[1], `${server.url}${path}`);
          assert.equal(url.origin, server.url, 'Fonts must be hosted inside the production artifact.');
          fontUrls.add(url.href);
        }
      } else assert.ok((await response.arrayBuffer()).byteLength > 0, path);
    }
    assert.ok(fontUrls.size >= 2, 'Both local Geist fonts must be served.');
    for (const url of fontUrls) {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.ok((await response.arrayBuffer()).byteLength > 10000, 'The font response must contain an actual WOFF2 file.');
    }
    const publicAsset = await fetch(`${server.url}/landingpage%20image.jpg`);
    assert.equal(publicAsset.status, 200);
    assert.match(publicAsset.headers.get('content-type') || '', /image\/jpeg/);
    const qr = await fetch(`${server.url}/api/qr?url=${encodeURIComponent(config.loginUrl)}&download=1`);
    assert.equal(qr.status, 200);
    assert.match(qr.headers.get('content-type') || '', /image\/svg\+xml/);
    assert.match(qr.headers.get('content-disposition') || '', /attachment/);
    assert.match(await qr.text(), /<svg/);
    console.log('PASS: all game pages, compiled assets, local fonts, public images and downloadable domain QR survive the standalone layout.');

    const deviceId = randomUUID();
    const joinResponse = await fetch(`${server.url}/api/game`, {
      method: 'POST', headers: { Origin: server.url, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: randomUUID(), gameId: initial.state.gameId,
        action: { type: 'join', teamNumber: 1, code: host.state.generatedTeams[0].teamCode, deviceId } }),
    });
    const joined = await jsonResponse<GamePayload>(joinResponse);
    assert.equal(joined.session?.id, deviceId);
    const playerCookie = joinResponse.headers.get('set-cookie')!.split(';')[0];
    assert.equal((await storedGame()).state!.participants[0].id, deviceId);
    const resumed = await jsonResponse<GamePayload>(await fetch(`${server.url}/api/game`, { headers: { Cookie: playerCookie } }));
    assert.equal(resumed.session?.id, deviceId);
    assert.equal(resumed.state.participants.length, 1);
    console.log('PASS: a participant joins the production artifact durably and resumes with its signed session.');

    const badSecret = 'fixture-short-secret';
    const bad = await launch({ SUPABASE_SERVICE_ROLE_KEY: undefined, SESSION_SECRET: badSecret });
    const storedBeforeFailure = await storedGame();
    const callsBeforeFailure = fixture.calls;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(`${bad.url}/api/health`);
      const body = await response.text();
      assert.equal(response.status, 503, body);
      assert.doesNotMatch(body, new RegExp(`${badSecret}|${testPassword}|fixture-key-only`));
      const report = JSON.parse(body) as { status: string; issues: { code: string }[] };
      assert.equal(report.status, 'not_ready');
      assert.ok(report.issues.some(issue => issue.code === 'SUPABASE_SERVER_KEY_MISSING'));
      assert.ok(report.issues.some(issue => issue.code === 'SESSION_SECRET_INVALID'));
    }
    const unavailable = await fetch(`${bad.url}/api/game`);
    assert.equal(unavailable.status, 503);
    assert.equal(bad.child.exitCode, null, bad.logs());
    assert.equal(fixture.calls, callsBeforeFailure, 'An invalid runtime configuration must not access the database.');
    assert.deepEqual(await storedGame(), storedBeforeFailure);
    console.log('PASS: invalid deployment configuration returns actionable, safe 503 diagnostics without a crash loop or database mutation.');
  } finally {
    await Promise.all(processes.map(stop));
    await fixture.stop();
    if (stage) await rm(stage, { recursive: true, force: true });
  }
}

void run().catch(error => { console.error(error); process.exitCode = 1; });
