import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { normalizeSonar, plan } from '../dist/discover.js';

const core = process.env.NIGHTPROOF_OMEGA_CORE ?? join(process.env.APPDATA ?? '.', 'npm', 'node_modules', '@future-agi', 'omega', 'hub-core.mjs');
const fixture = 'test/fixtures/arithmetic';
const broken = readFileSync(join(fixture, 'add.cjs'), 'utf8');
const sonar = readFileSync('test/fixtures/sonar.json', 'utf8');
const hex = (text) => createHash('sha256').update(text).digest('hex');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
function setup(mode = 'success', expected = broken.replace('a - b', 'a + b')) {
  const id = randomUUID().slice(0, 8);
  const root = `.nightproof/test-${id}`;
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'sonar.json'), sonar);
  const settings = join(root, 'config.json');
  writeFileSync(settings, JSON.stringify({ project: resolve(fixture), files: ['add.cjs', 'verify.cjs', 'regression.cjs'],
    checks: [{ id: 'sum', kind: 'test', file: 'add.cjs', args: ['verify.cjs'], timeoutMs: 5000 },
      { id: 'regression', kind: 'test', args: ['regression.cjs'], timeoutMs: 5000 }],
    regressions: ['regression'], repairs: [{ check: 'sum', file: 'add.cjs', instruction: 'Make the addition function return the sum.',
      expectedSha256: hex(expected), dependsOn: ['regression'], risk: 'low', complexity: 'small' }], timeBudgetMs: 120000,
    sonar: { importFile: 'sonar.json', origin: 'synthetic' } }));
  const dir = `.nightproof/run-${id}`;
  const flags = ['--config', settings, '--run', dir, '--omega-core', core, '--approve-checks', ...(mode ? ['--simulate', mode] : [])];
  return { dir, flags };
}
function cli(command, args, expected = 0) {
  const child = spawnSync(process.execPath, ['dist/cli.js', command, ...args], { encoding: 'utf8', timeout: 30000 });
  assert.ifError(child.error);
  assert.equal(child.status, expected, child.stderr + child.stdout);
  return child.stdout;
}

test('successful simulated workflow, fresh-process restart and no repeated completed task', () => {
  const { dir, flags } = setup();
  cli('start', [...flags, '--stop-after', 'repair_0'], 75);
  const original = json(join(dir, 'state.json'));
  assert.equal(original.outcomes['check-sum'].attempts, 1);
  assert.equal(original.outcomes['check-sum'].status, 'accepted');
  assert.ok(original.checkpoint.completedNodeIds.includes('repair_0'));
  cli('resume', flags);
  cli('resume', flags);
  const state = json(join(dir, 'state.json'));
  assert.deepEqual(state.outcomes['check-sum'], original.outcomes['check-sum']);
  assert.equal(state.outcomes['check-sum'].attempts, 1);
  assert.equal(state.checkpoint.phase, 'finished');
  assert.equal(readFileSync(join(fixture, 'add.cjs'), 'utf8'), broken);
  const report = JSON.parse(cli('report', ['--run', dir, '--json']));
  assert.equal(report.simulation, true);
  assert.deepEqual(report.outcomes[0].before.map((c) => c.status), ['fail', 'pass']);
  assert.deepEqual(report.outcomes[0].after.map((c) => c.status), ['pass', 'pass']);
  assert.ok(report.remaining.some((id) => id.startsWith('sonar-')));
  assert.match(readFileSync(join(dir, 'report.md'), 'utf8'), /Independent checks and inventory passed/);
});

for (const mode of ['wrong', 'extra', 'protected', 'timeout', 'auth', 'missing']) {
  test(`rejects simulated ${mode}`, () => {
    const expected = mode === 'wrong' ? broken.replace('a - b', 'a * b') : undefined;
    const { dir, flags } = setup(mode, expected);
    cli('start', flags);
    const o = json(join(dir, 'state.json')).outcomes['check-sum'];
    assert.equal(o.status, 'rejected');
    if (mode === 'wrong') assert.equal(o.after[0].status, 'fail');
    else if (['extra', 'protected'].includes(mode)) { assert.equal(o.after, undefined); assert.match(o.reason, /Unexpected file change/); }
    else assert.equal(o.receipt.status, mode);
  });
}

test('live path is prepared but does not dispatch without exact separate approval', () => {
  const { dir, flags } = setup(null);
  cli('start', flags, 75);
  const state = json(join(dir, 'state.json'));
  assert.equal(state.stage, 'awaiting-live-approval');
  assert.equal(state.waitingFor, resolve(dir, 'candidate-0/add.cjs'));
  assert.deepEqual(state.outcomes, {});
  assert.match(cli('status', ['--run', dir]), /awaiting-live-approval/);
  cli('resume', [...flags, '--live-target', resolve(dir, 'candidate-0/regression.cjs')], 1);
});

test('CLI init, scan and plan require explicit checks and preserve enrolled originals', () => {
  const { flags } = setup();
  const config = flags.slice(0, 2);
  const template = join(config[1], '..', 'template.json');
  cli('init', ['--config', template, '--project', fixture]);
  assert.deepEqual(json(template).checks, []);
  cli('init', ['--config', template, '--project', fixture], 1);
  cli('scan', config, 1);
  cli('plan', [...config, '--approve-checks', '--unknown'], 1);
  const scan = JSON.parse(cli('scan', [...config, '--approve-checks']));
  assert.deepEqual(scan.checks.map(check => check.status), ['fail', 'pass']);
  const ordered = JSON.parse(cli('plan', [...config, '--approve-checks']));
  assert.equal(ordered[0].issue.id, 'check-sum');
  assert.equal(ordered[0].issue.eligibility, 'eligible');
  assert.equal(readFileSync(join(fixture, 'add.cjs'), 'utf8'), broken);
});

test('maintenance refuses config drift and blocks an unverified dependency without an attempt', () => {
  const { dir, flags } = setup();
  const configPath = flags[1];
  const config = json(configPath);
  config.checks[1].args = ['verify.cjs'];
  writeFileSync(configPath, JSON.stringify(config));
  cli('start', [...flags, '--stop-after', 'prioritize'], 75);
  const previous = json(join(dir, 'state.json'));
  writeFileSync(configPath, JSON.stringify({ ...config, timeBudgetMs: 90000 }));
  cli('resume', flags, 1);
  assert.deepEqual(json(join(dir, 'state.json')), previous);
  writeFileSync(configPath, JSON.stringify(config));
  cli('resume', flags);
  assert.deepEqual(json(join(dir, 'state.json')).outcomes['check-sum'], {
    id: 'check-sum', status: 'blocked', attempts: 0, reason: 'Dependency was not verified.',
  });
});

test('Sonar import normalization and deterministic scoring, availability and dependencies', () => {
  const [finding] = normalizeSonar(JSON.parse(sonar), 'synthetic');
  assert.equal(finding.file, 'add.cjs');
  assert.equal(finding.severity, 'medium');
  assert.equal(finding.eligibility, 'blocked');
  assert.match(finding.evidence, /^synthetic/);
  const check = { ...finding, id: 'check-sum', source: 'test', confidence: 'high', verification: 'sum' };
  const repair = { check: 'sum', file: 'add.cjs', dependsOn: [], risk: 'low', complexity: 'small' };
  const config = { repairs: [repair], regressions: [] };
  assert.equal(plan(config, [finding, check])[0].issue.eligibility, 'eligible');
  assert.equal(plan({ ...config, repairs: [{ ...repair, risk: 'high' }] }, [check])[0].issue.eligibility, 'approval-required');
  assert.equal(plan({ ...config, repairs: [{ ...repair, dependsOn: ['sum'] }] }, [check])[0].issue.eligibility, 'blocked');
  assert.throws(() => normalizeSonar({ issues: [{ severity: 'BOGUS' }] }, 'exported'));
});
