import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';

const core = process.env.NIGHTPROOF_OMEGA_CORE ?? join(process.env.APPDATA ?? '.', 'npm', 'node_modules', '@future-agi', 'omega', 'hub-core.mjs');
const cli = 'dist/watch.js';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const fresh = () => `.nightproof/run-watch-test-${randomUUID().slice(0, 8)}`;

function invoke(args) {
  const child = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 30_000 });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

function options(dir, config) {
  return ['--run', dir, '--config', config, '--omega-core', core, '--approve-checks'];
}

test('real Omega short watch records genuine recurring checks and does not claim six hours', () => {
  const dir = fresh();
  const config = 'test/fixtures/arithmetic.nightproof.json';
  // Give the first real Omega import and Windows subprocesses time on a loaded host.
  const result = invoke(['start', ...options(dir, config), '--validation-ms', '10000', '--interval-ms', '2000']);
  assert.equal(result.stage, 'finished');
  assert.equal(result.sixHourEvidenceCandidate, false);
  assert.equal(result.modelRequests, 0);
  assert.equal(result.errorCycles, 0);
  assert.ok(result.completedCycles >= 2);
  const evidence = invoke(['evidence', '--run', dir]);
  const cycles = evidence.events.filter(event => event.kind === 'cycle_finished');
  assert.ok(cycles[0].details.delta.new.includes('check-sum'));
  assert.deepEqual(cycles.at(-1).details.delta, { new: [], changed: [], resolved: [] });
  assert.ok(cycles.every(event => event.details.checks.some(check => check.id === 'regression' && check.status === 'pass')));
  assert.ok(evidence.events.some(event => event.kind === 'omega_checkpoint' && event.details.phase === 'finished'));
  assert.ok(evidence.events.every(event => typeof event.timestamp === 'string' && Number.isSafeInteger(event.elapsedMs)));
  assert.doesNotMatch(JSON.stringify(evidence), /"(?:pid|priorPid)":/);
});

test('watch records a check timeout without reporting a completed healthy sweep', () => {
  const dir = fresh();
  const settings = `.nightproof/watch-config-${randomUUID().slice(0, 8)}.json`;
  mkdirSync('.nightproof', { recursive: true });
  writeFileSync(settings, JSON.stringify({ project: resolve('test/fixtures/watch'), files: ['add.cjs', 'verify.cjs'],
    checks: [{ id: 'sum', kind: 'test', file: 'add.cjs', args: ['verify.cjs'], timeoutMs: 50 }],
    regressions: [], repairs: [], timeBudgetMs: 10000 }));
  const result = invoke(['start', ...options(dir, settings), '--validation-ms', '1000']);
  assert.equal(result.stage, 'finished');
  assert.equal(result.errorCycles, result.completedCycles);
  assert.ok(result.errorCycles > 0);
  assert.equal(result.sixHourEvidenceCandidate, false);
  const cycles = invoke(['evidence', '--run', dir]).events.filter(event => event.kind === 'cycle_finished');
  assert.ok(cycles.length > 0);
  for (const { details } of cycles) {
    assert.equal(details.outcome, 'error');
    assert.equal(details.checks[0].status, 'timeout');
    assert.equal(details.delta, null);
  }
});

test('hard-killed watch resumes a native checkpoint in a fresh process', async t => {
  const dir = fresh();
  const settings = `.nightproof/watch-config-${randomUUID().slice(0, 8)}.json`;
  mkdirSync('.nightproof', { recursive: true });
  writeFileSync(settings, JSON.stringify({ project: resolve('test/fixtures/watch'), files: ['add.cjs', 'verify.cjs'],
    checks: [{ id: 'sum', kind: 'test', file: 'add.cjs', args: ['verify.cjs'], timeoutMs: 6000 }],
    regressions: [], repairs: [], timeBudgetMs: 10000 }));
  const flags = options(dir, settings);
  const child = spawn(process.execPath, [cli, 'start', ...flags, '--validation-ms', '1000'], { stdio: 'ignore' });
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  let saved;
  for (let i = 0; i < 300 && child.exitCode === null; i++) {
    try { saved = read(join(dir, 'watch.json')); } catch {}
    if (saved?.current?.checkpoint?.nextNodeIds.includes('watch_check') && saved.events.at(-1)?.kind === 'check_started') break;
    await wait(25);
  }
  assert.equal(saved?.events.at(-1)?.kind, 'check_started');
  assert.ok(saved.current.checkpoint.completedNodeIds.includes('watch_inspect'));
  assert.equal(invoke(['status', '--run', dir]).stage, 'running');
  assert.equal(child.kill('SIGKILL'), true);
  const terminated = await closed;
  assert.equal(terminated.signal, 'SIGKILL');
  assert.ok(!read(join(dir, 'watch.json')).endedAt);
  const result = invoke(['resume', ...flags, '--recover-pid', String(child.pid)]);
  assert.equal(result.stage, 'finished');
  assert.equal(result.recovered, true);
  assert.equal(result.errorCycles, 0);
  assert.equal(result.sixHourEvidenceCandidate, false);
  const journal = read(join(dir, 'watch.json'));
  const restart = journal.events.find(event => event.kind === 'process_recovered');
  assert.equal(restart?.details.priorPid, child.pid);
  assert.ok(Number.isInteger(restart?.details.pid));
  assert.notEqual(restart.details.pid, child.pid);
  const evidence = invoke(['evidence', '--run', dir]);
  const first = evidence.events.filter(event => event.cycle === 1);
  assert.equal(first.filter(event => event.kind === 'repository_inspected').length, 1);
  assert.equal(first.filter(event => event.kind === 'check_started').length, 2);
  assert.equal(first.filter(event => event.kind === 'check_returned').length, 1);
  assert.equal(first.find(event => event.kind === 'check_returned').details.status, 'pass');
  assert.ok(evidence.events.some(event => event.kind === 'process_recovered' && event.details.next.includes('watch_check')));
  t.diagnostic(JSON.stringify({ run: result.run, signal: terminated.signal, resumedAt: restart.details.next,
    freshProcess: true, inspections: 1, checkStarts: 2, checkReturns: 1, stage: result.stage, errorCycles: result.errorCycles }));
});
