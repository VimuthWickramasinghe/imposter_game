import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const requiredSecrets = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_PASSWORD', 'SESSION_SECRET'];
interface Call { tool: string; args: string[]; cwd: string }

// These binaries are deliberately isolated from real gcloud/curl: no cloud calls,
// production credentials, IAM changes, builds or deployments occur in this suite.
const fakeCli = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const tool = path.basename(process.argv[1]);
fs.appendFileSync(process.env.DEPLOYMENT_TEST_LOG, JSON.stringify({tool, args, cwd:process.cwd()})+'\\n');
const command = args.join(' ');
if (process.env.FAKE_FAIL && command.startsWith(process.env.FAKE_FAIL)) { console.error('Simulated permission/deployment failure'); process.exit(7); }
if (tool === 'curl') {
  const health = args.at(-1).endsWith('/api/health');
  if (process.env.FAKE_HTTP_FAIL === (health ? 'health' : 'game')) process.exit(22);
  console.log(health ? JSON.stringify({status:process.env.FAKE_HEALTH_STATUS || 'ready'}) : JSON.stringify({version:5,state:{gameId:'test-game'}}));
  process.exit(0);
}
if (command.startsWith('config get-value project')) console.log('test-project');
else if (command.startsWith('projects describe')) console.log('123456789');
else if (command.startsWith('run services list')) console.log(process.env.FAKE_RUNTIME || '');
else if (command.startsWith('builds get-default-service-account')) console.log('projects/test-project/serviceAccounts/build@test-project.iam.gserviceaccount.com');
else if (command.startsWith('iam service-accounts describe')) console.log(process.env.FAKE_DISABLED || 'False');
else if (command.startsWith('projects get-iam-policy')) console.log(process.env.FAKE_BUILD_ROLE === 'missing' ? '' : 'roles/run.builder');
else if (command.startsWith('secrets list')) console.log(JSON.parse(process.env.FAKE_SECRETS).map(name=>'projects/test-project/secrets/'+name).join('\\n'));
else if (command.startsWith('secrets versions list')) {
  if (args[3] !== process.env.FAKE_NO_VERSION) console.log('projects/test-project/secrets/'+args[3]+'/versions/'+(args[3]==='SESSION_SECRET' ? '7' : '3'));
}
else if (command.startsWith('run services describe')) console.log('https://imposter-test.run.app');
else if (command.startsWith('run deploy')) {
  if (process.env.FAKE_EXISTING_COMMAND && (!args.includes('--command=') || !args.includes('--args=') || !args.includes('--port=8080'))) {
    console.error('Existing npm start override was retained; standalone container failed to start.'); process.exit(8);
  }
  const removed = (args.find(arg=>arg.startsWith('--remove-env-vars=')) || '').split('=')[1]?.split(',') || [];
  for (const name of (process.env.FAKE_LITERAL_ENV || '').split(',').filter(Boolean)) {
    if (!removed.includes(name)) { console.error('Cannot update environment variable ['+name+'] to secret because it has already been set with a different type.'); process.exit(8); }
  }
}
else if (command.startsWith('services enable')) {}
else { console.error('Unexpected fake command: '+command); process.exit(9); }
`;

async function runDeployment(env: Record<string, string> = {}, args: string[] = []) {
  const folder = await mkdtemp(path.join(tmpdir(), 'imposter-deploy-test-'));
  const log = path.join(folder, 'calls.jsonl');
  await Promise.all(['gcloud', 'curl'].map(tool => writeFile(path.join(folder, tool), fakeCli, { mode: 0o755 })));
  try {
    const result = spawnSync('bash', [path.join(root, 'deploy-gcp.sh'), 'test-project', 'asia-south1', 'imposter-game', ...args], {
      cwd: folder, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, RUNTIME_SERVICE_ACCOUNT: '', BUILD_SERVICE_ACCOUNT: '', PATH: `${folder}${path.delimiter}${process.env.PATH}`,
        DEPLOYMENT_TEST_LOG: log, FAKE_SECRETS: JSON.stringify(requiredSecrets), ...env },
    });
    const calls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as Call);
    return { result, calls, output: `${result.stdout}\n${result.stderr}` };
  } finally { await rm(folder, { recursive: true, force: true }); }
}
function deployment(calls: Call[]) { return calls.find(call => call.tool === 'gcloud' && call.args[0] === 'run' && call.args[1] === 'deploy'); }
function flag(args: string[], name: string) {
  const joined = args.find(argument => argument.startsWith(`${name}=`));
  return joined ? joined.slice(name.length + 1) : args[args.indexOf(name) + 1];
}

test('Cloud Run deployment resolves source and accounts, pins secrets, and verifies real APIs without granting IAM', async () => {
  const { result, calls, output } = await runDeployment();
  assert.equal(result.status, 0, output);
  const deploy = deployment(calls); assert.ok(deploy);
  assert.equal(flag(deploy.args, '--source'), root);
  assert.equal(flag(deploy.args, '--service-account'), '123456789-compute@developer.gserviceaccount.com');
  assert.equal(flag(deploy.args, '--build-service-account'), 'projects/test-project/serviceAccounts/build@test-project.iam.gserviceaccount.com');
  assert.equal(flag(deploy.args, '--set-secrets'), 'SUPABASE_URL=SUPABASE_URL:3,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:3,ADMIN_PASSWORD=ADMIN_PASSWORD:3,SESSION_SECRET=SESSION_SECRET:7');
  assert.ok(deploy.args.includes('--clear-base-image'));
  assert.ok(calls.every(call => call.cwd === root));
  assert.ok(!calls.some(call => call.args.includes('add-iam-policy-binding') || call.args.includes('access') || call.args.includes('create')));
  assert.deepEqual(calls.filter(call => call.tool === 'curl').map(call => call.args.at(-1)), [
    'https://imposter-test.run.app/api/health', 'https://imposter-test.run.app/api/game?audience=display',
  ]);
  assert.match(output, /Deployment passed readiness checks/);
});

test('existing runtime identity and optional LOGIN_URL are preserved and pinned', async () => {
  const { result, calls, output } = await runDeployment({ FAKE_RUNTIME: 'runtime@test-project.iam.gserviceaccount.com', FAKE_SECRETS: JSON.stringify([...requiredSecrets, 'LOGIN_URL']) });
  assert.equal(result.status, 0, output);
  const deploy = deployment(calls); assert.ok(deploy);
  assert.equal(flag(deploy.args, '--service-account'), 'runtime@test-project.iam.gserviceaccount.com');
  assert.match(flag(deploy.args, '--set-secrets'), /LOGIN_URL=LOGIN_URL:3/);
  assert.doesNotMatch(flag(deploy.args, '--set-secrets'), /latest/);
});

test('operator-selected service accounts override discovered defaults', async () => {
  const { result, calls, output } = await runDeployment({}, ['host@test-project.iam.gserviceaccount.com', 'builder@test-project.iam.gserviceaccount.com']);
  assert.equal(result.status, 0, output);
  const deploy = deployment(calls); assert.ok(deploy);
  assert.equal(flag(deploy.args, '--service-account'), 'host@test-project.iam.gserviceaccount.com');
  assert.equal(flag(deploy.args, '--build-service-account'), 'projects/test-project/serviceAccounts/builder@test-project.iam.gserviceaccount.com');
  assert.ok(!calls.some(call => call.args[0] === 'builds' || call.args[2] === 'list' && call.args[0] === 'run'));
});

test('existing plain credential/domain variables can be migrated to secret references in the same revision', async () => {
  const names = [...requiredSecrets, 'LOGIN_URL'];
  const { result, calls, output } = await runDeployment({ FAKE_LITERAL_ENV: names.join(','), FAKE_SECRETS: JSON.stringify(names) });
  assert.equal(result.status, 0, output);
  const deploy = deployment(calls); assert.ok(deploy);
  const removed = flag(deploy.args, '--remove-env-vars').split(',');
  for (const name of names) assert.ok(removed.includes(name));
  assert.match(flag(deploy.args, '--set-secrets'), /SESSION_SECRET=SESSION_SECRET:7/);
  assert.match(flag(deploy.args, '--set-secrets'), /LOGIN_URL=LOGIN_URL:3/);
});

test('existing container command and argument overrides are cleared so standalone Docker entrypoint starts', async () => {
  const { result, calls, output } = await runDeployment({ FAKE_EXISTING_COMMAND: 'npm start' });
  assert.equal(result.status, 0, output);
  const deploy = deployment(calls); assert.ok(deploy);
  // Each reset is one nonempty argv token, which survives legacy PowerShell's
  // dropping of empty native arguments. The SDK parses an empty flag value.
  assert.ok(deploy.args.includes('--command='));
  assert.ok(deploy.args.includes('--args='));
  assert.ok(deploy.args.includes('--port=8080'));
});

test('API setup, IAM read and secret-list permission failures abort before deployment', async () => {
  for (const command of ['services enable', 'projects get-iam-policy', 'secrets list']) {
    const { result, calls, output } = await runDeployment({ FAKE_FAIL: command });
    assert.notEqual(result.status, 0, output);
    assert.equal(deployment(calls), undefined);
    assert.doesNotMatch(output, /Deployment passed readiness checks/);
  }
});

test('missing source-build role gives an actionable command without applying IAM', async () => {
  const { result, calls, output } = await runDeployment({ FAKE_BUILD_ROLE: 'missing' });
  assert.notEqual(result.status, 0, output);
  assert.equal(deployment(calls), undefined);
  assert.match(output, /gcloud projects add-iam-policy-binding 'test-project'[^\n]*roles\/run.builder/);
  assert.ok(!calls.some(call => call.args.includes('add-iam-policy-binding')));
});

test('disabled service accounts, missing required secrets, and disabled secret versions cannot deploy', async () => {
  const scenarios: Record<string, string>[] = [{ FAKE_DISABLED: 'True' }, { FAKE_SECRETS: JSON.stringify(requiredSecrets.slice(0, 3)) }, { FAKE_NO_VERSION: 'SESSION_SECRET' }];
  for (const env of scenarios) {
    const { result, calls, output } = await runDeployment(env);
    assert.notEqual(result.status, 0, output);
    assert.equal(deployment(calls), undefined);
    assert.doesNotMatch(output, /Deployment passed readiness checks/);
  }
});

test('Cloud Run build/deploy errors do not produce a false success or verification requests', async () => {
  const { result, calls, output } = await runDeployment({ FAKE_FAIL: 'run deploy' });
  assert.notEqual(result.status, 0, output);
  assert.equal(calls.filter(call => call.tool === 'curl').length, 0);
  assert.doesNotMatch(output, /Deployment passed readiness checks/);
});

test('failed health/game HTTP responses or a degraded health response fail deployment verification', async () => {
  const scenarios: Record<string, string>[] = [{ FAKE_HTTP_FAIL: 'health' }, { FAKE_HTTP_FAIL: 'game' }, { FAKE_HEALTH_STATUS: 'degraded' }];
  for (const env of scenarios) {
    const { result, output } = await runDeployment(env);
    assert.notEqual(result.status, 0, output);
    assert.doesNotMatch(output, /Deployment passed readiness checks/);
  }
});

test('PowerShell deployment guards all native gcloud calls and preserves deployment safety settings', async () => {
  // A PowerShell runtime is not assumed on the Unix CI worker. Bash behavior is
  // executed above; these assertions keep the Windows entry point from reverting.
  const ps = await readFile(path.join(root, 'deploy-gcp.ps1'), 'utf8');
  assert.match(ps, /Set-StrictMode -Version Latest/);
  assert.match(ps, /\$ErrorActionPreference = "Stop"/);
  assert.equal((ps.match(/& gcloud/g) || []).length, 1);
  assert.match(ps, /if \(\$LASTEXITCODE -ne 0\) \{ throw/);
  assert.match(ps, /--clear-base-image/);
  assert.match(ps, /'--command=' '--args=' --port=8080/);
  assert.match(ps, /--build-service-account/);
  assert.match(ps, /--service-account/);
  assert.match(ps, /--remove-env-vars=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,ADMIN_PASSWORD,SESSION_SECRET,LOGIN_URL,/);
  assert.match(ps, /state=ENABLED/);
  assert.match(ps, /Invoke-RestMethod -Uri "\$serviceUrl\/api\/health"/);
  assert.match(ps, /Invoke-RestMethod -Uri "\$serviceUrl\/api\/game\?audience=display"/);
  assert.doesNotMatch(ps, /keyblocks\.org|:latest|Invoke-Gcloud[^\n]+add-iam-policy-binding/);
});

test('Cloud source upload explicitly excludes credentials, local sessions, build output and dependencies', async () => {
  const ignore = await readFile(path.join(root, '.gcloudignore'), 'utf8');
  for (const pattern of ['.env*', '.imposter-data', '.next', '.git', 'node_modules', '*.pem']) assert.ok(ignore.split('\n').includes(pattern));
  for (const essential of ['Dockerfile', 'package-lock.json', 'src', 'public']) assert.ok(!ignore.split('\n').includes(essential));
});
