import assert from 'node:assert/strict';
import test from 'node:test';
import { ConfigurationError, hostCredentials, runtimeConfiguration, signingSecret, storageConfiguration } from '../src/lib/runtime-config.server';
import { GET as getHealth } from '../src/app/api/health/route';

type Environment = Record<string, string | undefined>;
const privateValues = {
  key: 'sb_secret_fixture-private-key-only',
  password: 'fixture-private-host-password',
  secret: 'fixture-private-session-secret-at-least-32-characters',
};
const production: Environment = {
  NODE_ENV: 'production', K_SERVICE: 'fixture-service',
  SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_SERVICE_ROLE_KEY: privateValues.key,
  ADMIN_PASSWORD: privateValues.password, SESSION_SECRET: privateValues.secret,
};
const environmentKeys = [
  'NODE_ENV', 'K_SERVICE', 'GAME_STORAGE', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_USERNAME', 'ADMIN_PASSWORD', 'SESSION_SECRET',
];
async function withEnvironment<T>(env: Environment, operation: () => Promise<T>): Promise<T> {
  const previous = new Map(environmentKeys.map(key => [key, process.env[key]]));
  try {
    for (const key of environmentKeys) {
      if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
    }
    return await operation();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}
function safeReport(value: unknown) {
  const text = JSON.stringify(value);
  for (const secret of Object.values(privateValues)) assert.equal(text.includes(secret), false, 'Readiness reports must never contain credentials');
}
function issues(operation: () => unknown) {
  try { operation(); } catch (error) {
    assert.ok(error instanceof ConfigurationError); safeReport(error.issues);
    return error.issues;
  }
  assert.fail('Invalid configuration should be rejected');
}
async function withDatabaseResponse<T>(reply: () => Promise<Response>, operation: () => Promise<T>) {
  const previous = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (input, init) => {
    requests++;
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.pathname, '/rest/v1/rpc/imposter_game_readiness', 'Health must use only the read-only readiness RPC');
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), {}, 'Health must not create command receipts');
    assert.equal(init?.cache, 'no-store');
    return reply();
  };
  try { return { value: await operation(), requests }; } finally { globalThis.fetch = previous; }
}
function databaseReply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
const readyDatabase = { ready: true, issues: [], schema: '20261008', checks: ['runtime_tables', 'runtime_record', 'read_rpc', 'write_rpc', 'service_role_permissions'] };

test('production missing configuration gives actionable codes without accepting local defaults', () => {
  const missing = issues(() => runtimeConfiguration({ NODE_ENV: 'production' }));
  assert.deepEqual(missing.map(issue => issue.code), [
    'SUPABASE_URL_MISSING', 'SUPABASE_SERVER_KEY_MISSING', 'ADMIN_PASSWORD_MISSING', 'SESSION_SECRET_INVALID',
  ]);
  assert.ok(missing.every(issue => issue.message.includes('Set ')));
});

test('Cloud Run rejects local file mode and development credential defaults', () => {
  const fileIssues = issues(() => runtimeConfiguration({ ...production, NODE_ENV: 'development', GAME_STORAGE: 'file' }));
  assert.deepEqual(fileIssues.map(issue => issue.code), ['FILE_STORAGE_ON_CLOUD_RUN']);
  const missing = issues(() => runtimeConfiguration({ NODE_ENV: 'development', K_SERVICE: 'fixture-service' }));
  assert.ok(missing.some(issue => issue.code === 'ADMIN_PASSWORD_MISSING'));
  assert.ok(missing.some(issue => issue.code === 'SESSION_SECRET_INVALID'));
});

test('publishable and anon/authenticated JWT keys cannot be used as server credentials', () => {
  const keyValues = [
    'sb_publishable_fixture',
    ...['anon', 'authenticated'].map(role => `e30.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.fixture-signature`),
  ];
  for (const key of keyValues) {
    const denied = issues(() => storageConfiguration({ ...production, SUPABASE_SERVICE_ROLE_KEY: key }));
    assert.ok(denied.some(issue => issue.code === 'SUPABASE_SERVER_KEY_INVALID'));
    assert.equal(JSON.stringify(denied).includes(key), false);
  }
});

test('blank and newline secrets produce safe correction instructions', () => {
  assert.equal(issues(() => hostCredentials({ ...production, ADMIN_PASSWORD: '   ' }))[0].code, 'ADMIN_PASSWORD_MISSING');
  assert.equal(issues(() => hostCredentials({ ...production, ADMIN_PASSWORD: `${privateValues.password}\n` }))[0].code, 'ADMIN_PASSWORD_NEWLINE');
  for (const secret of [' '.repeat(40), `${privateValues.secret}\n`, `${privateValues.secret}\r`, 'too-short']) {
    assert.equal(issues(() => signingSecret({ ...production, SESSION_SECRET: secret }))[0].code, 'SESSION_SECRET_INVALID');
  }
});

test('explicit local production file smoke mode is allowed without a database', async () => {
  const env = { NODE_ENV: 'production', GAME_STORAGE: 'file', ADMIN_PASSWORD: privateValues.password, SESSION_SECRET: privateValues.secret };
  assert.deepEqual(runtimeConfiguration(env), { storage: { mode: 'file' } });
  await withEnvironment(env, async () => {
    const { value: response, requests } = await withDatabaseResponse(async () => { throw new Error('Local health must not contact Supabase'); }, getHealth);
    assert.equal(requests, 0); assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const report = await response.json(); safeReport(report);
    assert.deepEqual(report, { status: 'ready', storage: 'local', checks: ['configuration'], issues: [] });
  });
});

test('Supabase health returns ready using only the readiness RPC, without seeding a new game', async () => {
  await withEnvironment(production, async () => {
    const { value: response, requests } = await withDatabaseResponse(async () => databaseReply(readyDatabase), getHealth);
    assert.equal(requests, 1); assert.equal(response.status, 200);
    const report = await response.json(); safeReport(report);
    assert.equal(report.status, 'ready'); assert.equal(report.storage, 'supabase');
    assert.ok(report.checks.includes('configuration')); assert.deepEqual(report.issues, []);
  });
});

test('health rejects missing configuration before making any database request', async () => {
  await withEnvironment({ NODE_ENV: 'production', K_SERVICE: 'fixture-service' }, async () => {
    const { value: response, requests } = await withDatabaseResponse(async () => { throw new Error('Invalid configuration must fail before the network'); }, getHealth);
    assert.equal(requests, 0); assert.equal(response.status, 503);
    const report = await response.json(); safeReport(report);
    assert.equal(report.status, 'not_ready'); assert.equal(report.storage, 'unconfigured');
    assert.equal(report.issues.length, 4);
  });
});

test('database migration, permission and connectivity failures return safe 503 issue codes', async t => {
  const scenarios = [
    { label: 'missing read RPC', code: 'PGRST202', expected: 'DATABASE_MIGRATION_REQUIRED', status: 404 },
    { label: 'missing runtime table', code: '42P01', expected: 'DATABASE_MIGRATION_REQUIRED', status: 404 },
    { label: 'permission denied', code: '42501', expected: 'DATABASE_ACCESS_DENIED', status: 403 },
    { label: 'invalid JWT', code: 'PGRST301', expected: 'DATABASE_ACCESS_DENIED', status: 401 },
    { label: 'invalid API key at the Supabase gateway', code: '', expected: 'DATABASE_ACCESS_DENIED', status: 401 },
    { label: 'database unavailable', code: 'OUTAGE', expected: 'DATABASE_UNAVAILABLE', status: 503 },
  ];
  for (const scenario of scenarios) await t.test(scenario.label, async () => {
    await withEnvironment(production, async () => {
      const { value: response } = await withDatabaseResponse(async () => databaseReply({
        code: scenario.code, message: `Private database error with ${privateValues.key}`, details: privateValues.password, hint: privateValues.secret,
      }, scenario.status), getHealth);
      assert.equal(response.status, 503);
      const report = await response.json(); safeReport(report);
      assert.equal(report.status, 'not_ready'); assert.equal(report.issues[0].code, scenario.expected);
    });
  });
  await t.test('network failure', async () => {
    await withEnvironment(production, async () => {
      const { value: response } = await withDatabaseResponse(async () => { throw new Error(`Network failure with ${privateValues.secret}`); }, getHealth);
      assert.equal(response.status, 503);
      const report = await response.json(); safeReport(report);
      assert.equal(report.issues[0].code, 'DATABASE_UNAVAILABLE');
    });
  });
});

test('partial migrations and missing runtime records are not reported as ready', async () => {
  for (const problems of [
    ['MISSING_FUNCTION:imposter_commit_game_state', 'MISSING_FUNCTION:imposter_commit_game_batch'],
    ['MISSING_TABLE:game_runtime_commands'],
    ['MISSING_RUNTIME_ROW'],
  ]) {
    await withEnvironment(production, async () => {
      const { value: response } = await withDatabaseResponse(async () => databaseReply({ ...readyDatabase, ready: false, issues: problems }), getHealth);
      assert.equal(response.status, 503);
      const report = await response.json();
      safeReport(report); assert.equal(report.status, 'not_ready');
      assert.equal(report.issues[0].code, 'DATABASE_SCHEMA_NOT_READY');
    });
  }
});
