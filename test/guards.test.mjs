import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { loadConfig, relativeFile } from '../dist/config.js';
import { resolveGitExecutable } from '../dist/git.js';
import { tirionWorker } from '../dist/worker.js';
import { checkedFile, equal, replaceAtomicFile } from '../dist/workspace.js';

function scratch(t) {
  const root = resolve('.nightproof');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'guards-'));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}

for (const scenario of ['recover', 'exhaust', 'nonretryable', 'non-Windows']) {
  test(`atomic replacement: ${scenario}`, t => {
    const dir = scratch(t);
    const target = join(dir, 'watch.json');
    const temp = `${target}.tmp`;
    writeFileSync(target, 'old journal');
    writeFileSync(temp, 'new journal');
    const waits = [];
    let attempts = 0;
    const code = scenario === 'nonretryable' ? 'ENOENT' : 'EPERM';
    const run = () => replaceAtomicFile(temp, target, scenario === 'non-Windows' ? 'linux' : 'win32', (from, to) => {
      assert.equal(from, temp);
      assert.equal(to, target);
      assert.equal(readFileSync(from, 'utf8'), 'new journal');
      assert.equal(readFileSync(to, 'utf8'), 'old journal');
      if (++attempts === 3 && scenario === 'recover') renameSync(from, to);
      else throw Object.assign(new Error('synthetic filesystem error'), { code });
    }, ms => waits.push(ms));
    if (scenario === 'recover') {
      run();
      assert.deepEqual(waits, [10, 25]);
      assert.equal(attempts, 3);
      assert.equal(readFileSync(target, 'utf8'), 'new journal');
    } else {
      assert.throws(run, { message: `Atomic rename failed (${code})` });
      assert.deepEqual(waits, scenario === 'exhaust' ? [10, 25, 50, 100] : []);
      assert.equal(attempts, waits.length + 1);
      assert.equal(readFileSync(target, 'utf8'), 'old journal');
      assert.equal(readFileSync(temp, 'utf8'), 'new journal');
    }
  });
}

test('config rejects invalid check and repair scope rather than silently accepting it', t => {
  const dir = scratch(t);
  const config = join(dir, 'config.json');
  const raw = {
    project: '.', files: ['add.cjs', 'verify.cjs'],
    checks: [{ id: 'sum', kind: 'test', file: 'add.cjs', args: ['verify.cjs'], timeoutMs: 1000 }],
    regressions: [], repairs: [], timeBudgetMs: 120000,
  };
  const load = patch => {
    writeFileSync(config, JSON.stringify({ ...raw, ...patch }));
    return loadConfig(config);
  };
  assert.equal(load({}).checks[0].failureExit, 1);
  assert.throws(() => load({ files: ['add.cjs', 'ADD.cjs'] }), /Duplicate/);
  assert.throws(() => load({ checks: [{ ...raw.checks[0], args: ['unapproved.cjs'] }] }), /not enrolled/);
  assert.throws(() => load({ checks: [{ ...raw.checks[0], timeoutMs: 30_001 }] }), /permitted range/);
  assert.throws(() => load({ regressions: ['unknown'] }), /Unknown check/);
  assert.throws(() => load({ repairs: [{ check: 'sum', file: 'verify.cjs' }] }), /Repair target/);
});

test('workspace rejects traversal, credentials and hard-linked inputs', t => {
  const dir = scratch(t);
  for (const valid of ['lib/add.cjs', 'docs/credentials-guide.md', 'secretsauce/config.json', 'private.pem.txt']) {
    assert.equal(relativeFile(valid), valid);
  }
  for (const unsafe of ['../add.cjs', 'lib\\add.cjs', 'credentials/config.json', 'node_modules/pkg/index.js',
    'auth.json', 'config/OAUTH.JSON', 'private.pem', 'private.key', 'private.p12', 'private.pfx', 'secret.encrypted',
    'CON.txt', 'alias.']) {
    assert.throws(() => relativeFile(unsafe), /Unsafe/);
  }
  const file = join(dir, 'add.cjs');
  writeFileSync(file, 'fixture');
  assert.equal(checkedFile(dir, 'add.cjs'), file);
  linkSync(file, join(dir, 'alias.cjs'));
  assert.throws(() => checkedFile(dir, 'add.cjs'), /Unsafe/);
  assert.throws(() => checkedFile(dir, 'alias.cjs'), /Unsafe/);
  assert.equal(equal({ a: 'same' }, { a: 'same', b: 'extra' }), false);
  assert.equal(equal({ a: 'same' }, { b: 'same' }), false);
});

test('Git resolution uses only trusted absolute paths and fails closed when none are supported', () => {
  const path = resolveGitExecutable();
  assert.ok(path);
  assert.match(path, process.platform === 'win32' ? /^[A-Z]:\\/i : /^\/(?:usr\/bin|bin)\/git$/);
  const inheritedPath = process.env.PATH;
  try {
    process.env.PATH = process.platform === 'win32' ? String.raw`C:\untrusted` : '/untrusted';
    assert.equal(resolveGitExecutable(), path);
  } finally {
    if (inheritedPath === undefined) delete process.env.PATH;
    else process.env.PATH = inheritedPath;
  }
  assert.equal(resolveGitExecutable('freebsd'), undefined);
});

test('live adapter enforces the target and fails closed on invalid synthetic receipts', t => {
  const dir = scratch(t);
  const target = join(dir, 'add.cjs');
  const request = { target, workspace: dir, output: dir, timeoutMs: 60_000, instruction: 'valid receipt' };
  const worker = tirionWorker(resolve('test/fixtures/omega-receipt-double.cjs'), target);
  process.env.NIGHTPROOF_TEST_SECRET = 'synthetic-marker';
  t.after(() => { delete process.env.NIGHTPROOF_TEST_SECRET; });
  assert.equal(worker.repair({ ...request, target: join(dir, 'unexpected.cjs') }).status, 'permission');
  assert.equal(worker.repair({ ...request, timeoutMs: 2000 }).status, 'timeout');
  const ok = worker.repair(request);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.omegaExit, 0);
  for (const instruction of ['argv mismatch', 'degraded sandbox', 'cancelled receipt', 'malformed receipt']) {
    assert.equal(worker.repair({ ...request, instruction }).status, 'failed', instruction);
  }
  assert.equal(worker.repair({ ...request, instruction: 'timeout receipt' }).status, 'timeout');
  assert.equal(worker.repair({ ...request, instruction: 'auth failure' }).status, 'auth');
});

function runScript(script, args, cwd, env = process.env, expected = 0) {
  const result = spawnSync(process.execPath, [resolve(script), ...args], { cwd, env, encoding: 'utf8', timeout: 30_000 });
  assert.ifError(result.error);
  assert.equal(result.status, expected, result.stderr);
  return result;
}

test('Phase 0.5 operational script records a native stop and verifies a fresh-process resume', () => {
  mkdirSync('.smoke-test', { recursive: true });
  const core = process.env.NIGHTPROOF_OMEGA_CORE ?? join(process.env.APPDATA, 'npm', 'node_modules', '@future-agi', 'omega', 'hub-core.mjs');
  const script = 'scripts/phase-0.5-checkpoint.mjs';
  const result = runScript(script, ['demo', core], '.');
  const demo = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  assert.equal(demo.startExit, 75);
  assert.equal(demo.resumeExit, 0);
  assert.notEqual(demo.effects[0].pid, demo.effects[1].pid);
  assert.deepEqual(demo.effects.map(row => row.value), [2, 4, 5]);
  const verified = JSON.parse(runScript(script, ['verify', demo.work], '.').stdout);
  assert.deepEqual(verified.result.output, { value: 5 });
});

test('Phase 1 operational preflight validates protected decisions and fails closed using only a receipt double', t => {
  const dir = scratch(t);
  const run = join(dir, '.nightproof', 'run-phase1-live-02');
  const candidate = join(run, 'candidate-0');
  const original = join(dir, 'test', 'fixtures', 'arithmetic');
  const appData = join(dir, 'appdata');
  const omega = join(appData, 'npm', 'node_modules', '@future-agi', 'omega');
  for (const path of [candidate, original, omega]) mkdirSync(path, { recursive: true });
  const baseline = {};
  for (const name of ['add.cjs', 'regression.cjs', 'verify.cjs']) {
    baseline[name] = createHash('sha256').update(name).digest('hex');
    writeFileSync(join(candidate, name), name);
    writeFileSync(join(original, name), name);
  }
  const state = { id: 'run-phase1-live-02', stage: 'awaiting-live-approval', worker: 'tirion', waitingFor: join(candidate, 'add.cjs'),
    outcomes: {}, original: baseline, checkpoint: { nextNodeIds: ['repair_0'] } };
  const statePath = join(run, 'state.json');
  writeFileSync(statePath, JSON.stringify(state));
  writeFileSync(join(omega, 'package.json'), JSON.stringify({ name: '@future-agi/omega', version: '1.7.0' }));
  const launcher = join(omega, 'omega-launch.cjs');
  // This stub only returns model-free diagnostic receipts; it cannot delegate or edit.
  writeFileSync(launcher, `
const assert = require('node:assert/strict');
const { join } = require('node:path');
const flags = process.argv.slice(2);
assert.ok(flags.includes('--no-record-session') && !flags.includes('--prompt'));
const args = flags.slice(flags.indexOf('--arg')).filter((_, i) => i % 2 === 1);
assert.deepEqual(args.slice(4, 7), ['permissions', 'check', 'edit']);
const candidate = args[8] === join(process.cwd(), 'add.cjs');
const data = { decision: candidate ? 'allow' : 'deny', matched_rule: candidate ? {
  action: 'Allow', source: 'Local', target: '.nightproof/run-phase1-live-02/candidate-0/add.cjs',
} : null };
const stdout = JSON.stringify({ schema: 1, command: 'permissions.check', data });
console.log(JSON.stringify({ result: { args, exitCode: 0, timedOut: false, cancelled: false, stdout } }));
`);
  const script = 'scripts/phase-1-live-preflight.cjs';
  const env = { ...process.env, APPDATA: appData };
  const ok = runScript(script, [], dir, env);
  assert.equal(ok.stdout.match(/^PASS /gm)?.length, 12);
  assert.match(ok.stdout, /^GO: Model-free/m);
  assert.match(runScript(script, ['--candidate-only'], dir, env).stdout, /Protected-target preflight was not run/);
  assert.match(runScript(script, ['--invalid'], dir, env, 1).stderr, /Only --candidate-only/);
  writeFileSync(launcher, `console.log(JSON.stringify({result:{exitCode:1,stderr:JSON.stringify({schema:1,command:'permissions.check',error:{kind:'config_error',message:'TOML config error'}})}})); process.exitCode=1;`);
  const bad = runScript(script, ['--candidate-only'], dir, env, 1);
  assert.match(bad.stderr, /failed receipt checks/);
  assert.match(bad.stdout, /"configDiagnostic":true/);
  assert.doesNotMatch(bad.stdout, /TOML config error/);
  assert.deepEqual(JSON.parse(readFileSync(statePath, 'utf8')), state);
});
