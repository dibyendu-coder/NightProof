'use strict';

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { lstatSync, readFileSync, readdirSync, realpathSync } = require('node:fs');
const { join, resolve } = require('node:path');

const id = 'run-phase1-live-02';
const run = resolve('.nightproof', id);
const worker = join(run, 'candidate-0');
const candidate = join(worker, 'add.cjs');
const original = resolve('test/fixtures/arithmetic');
const oldCandidate = resolve('.nightproof/run-phase1-live/candidate-0/add.cjs');
const ruleTarget = `.nightproof/${id}/candidate-0/add.cjs`;
const names = ['add.cjs', 'regression.cjs', 'verify.cjs'].sort((a, b) => a.localeCompare(b));
const statePath = join(run, 'state.json');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|pathext|systemroot|windir|appdata|localappdata|userprofile|home|temp|tmp|programfiles|programdata)$/i.test(key)));
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

class PreflightError extends Error {}
function requireThat(condition, message) {
  if (!condition) throw new PreflightError(message);
}

function verifyBaseline(state, stateHash) {
  requireThat(!readdirSync(run).some(name => name === 'active.lock' || name.startsWith('worker-')) &&
    hash(readFileSync(statePath)) === stateHash, 'Run is locked, has worker artifacts, or changed.');
  requireThat(JSON.stringify(readdirSync(worker).sort((a, b) => a.localeCompare(b))) === JSON.stringify(names), 'Unexpected candidate inventory.');
  for (const dir of [worker, original]) {
    for (const name of names) {
      const path = join(dir, name);
      const item = lstatSync(path);
      requireThat(item.isFile() && item.nlink === 1 && realpathSync(path) === path &&
        hash(readFileSync(path)) === state.original?.[name], `Unsafe path or baseline mismatch: ${name}.`);
    }
  }
}

function receiptChecks(out, child) {
  let receipt;
  try { receipt = JSON.parse(out.stdout); } catch {}
  const result = receipt?.result;
  const receiptObject = receipt !== null && typeof receipt === 'object' && !Array.isArray(receipt);
  const value = (actual, expected, sanitize) => actual === expected ? 'pass' :
    actual === undefined ? 'missing' : `fail (${sanitize(actual)})`;
  const exit = code => Number.isSafeInteger(code) ? code : code === null ? 'no exit code' : 'invalid';
  const flag = state => state === true ? 'true' : 'invalid';
  const status = state => ['failed', 'cancelled', 'timed_out', 'running', 'pending'].includes(state) ? state : 'unexpected value';
  return {
    result,
    checks: {
      omegaSpawn: out.error ? (out.error.code === 'ETIMEDOUT' ? 'fail (timeout)' : 'fail (process error)') : 'pass',
      omegaExit: value(out.status, 0, exit),
      receiptJson: receiptObject ? 'pass' : 'missing or invalid',
      // This diagnostic always uses --no-record-session. Omega 1.7.0 can omit
      // session status in that mode; the child result and policy checks still gate success.
      receiptStatus: receiptObject && !Object.hasOwn(receipt, 'status') ? 'not reported (unrecorded receipt)' :
        value(receipt?.status, 'succeeded', status),
      childExit: value(result?.exitCode, 0, exit),
      childTimedOut: value(result?.timedOut, false, flag),
      childCancelled: value(result?.cancelled, false, flag),
      childArgv: result?.args === undefined ? 'missing' : !Array.isArray(result.args) ? 'fail (not an array)' :
        JSON.stringify(result.args) === JSON.stringify(child) ? 'pass' : 'fail (mismatch)',
    },
  };
}

function childFailure(result) {
  const stderr = typeof result?.stderr === 'string' ? result.stderr.trim() : '';
  let envelope;
  try { envelope = JSON.parse(stderr); } catch {}
  const error = envelope?.schema === 1 && envelope.error && typeof envelope.error === 'object' ? envelope.error : null;
  const kinds = ['invalid_argument', 'invalid_args', 'config_error', 'permission_denied', 'not_found', 'io_error', 'internal_error'];
  const text = error ? [error.kind, error.message].filter(part => typeof part === 'string').join(' ') : stderr;
  return {
    stderrFormat: error ? 'error envelope' : stderr ? 'unstructured' : 'empty',
    permissionCheckEnvelope: error ? envelope.command === 'permissions.check' : null,
    errorKind: error ? kinds.includes(error.kind) ? error.kind : 'unrecognized' : null,
    accessDenied: /access (?:is )?denied|permission denied|os error 5\b/i.test(text),
    configDiagnostic: /config(?:uration)? (?:failed|error|file|parse)|local-settings|permission rule|\btoml\b/i.test(text),
    argumentDiagnostic: /unexpected argument|unrecognized (?:option|argument)|invalid (?:argument|value)|usage:/i.test(text),
  };
}

function permission(entry, label, target, mustAllow, showReceipt) {
  const child = ['-C', worker, '--access', 'manual', 'permissions', 'check', 'edit', '--target', target, '--json'];
  const args = ['subagent', 'run', '--command', 'tirion', '--cwd', worker,
    '--task', 'Model-free permission diagnostic only. No prompt or repair.',
    '--timeout-ms', '30000', '--max-depth', '1', '--no-record-session', '--json',
    ...child.flatMap(arg => ['--arg', arg])];
  const out = spawnSync(process.execPath, [entry, ...args], {
    cwd: worker, env, encoding: 'utf8', timeout: 33000, killSignal: 'SIGKILL',
    maxBuffer: 1024 * 1024, windowsHide: true,
  });
  const { result, checks } = receiptChecks(out, child);
  const failed = Object.keys(checks).filter(key => checks[key] !== 'pass' &&
    !(key === 'receiptStatus' && checks[key] === 'not reported (unrecorded receipt)'));
  if (showReceipt || failed.length) console.log(`RECEIPT ${label}: ${JSON.stringify(checks)}`);
  if (showReceipt && Number.isSafeInteger(result?.exitCode) && result.exitCode !== 0) {
    console.log(`CHILD ERROR ${label}: ${JSON.stringify(childFailure(result))}`);
  }
  requireThat(failed.length === 0, `${label}: failed receipt checks: ${failed.join(', ')}.`);
  let response;
  try { response = JSON.parse(result.stdout); } catch {}
  requireThat(response?.schema === 1 && response.command === 'permissions.check' && response.data,
    `${label}: unexpected permission JSON.`);
  const decision = lower(response.data.decision);
  const rule = response.data.matched_rule;
  requireThat(mustAllow ? decision === 'allow' && rule?.target === ruleTarget &&
    lower(rule.action) === 'allow' && lower(rule.source) === 'local' : decision === 'ask' || decision === 'deny',
  `${label}: expected ${mustAllow ? 'the exact Local Allow' : 'Ask or Deny'}.`);
  console.log(`PASS ${label}: ${decision}${mustAllow ? ' via exact Local Edit rule' : ''}`);
}

try {
  const options = process.argv.slice(2);
  const candidateOnly = options.length === 1 && options[0] === '--candidate-only';
  requireThat(options.length === 0 || candidateOnly, 'Only --candidate-only is supported.');
  requireThat(process.env.APPDATA, 'APPDATA is unavailable.');
  const omega = join(process.env.APPDATA, 'npm', 'node_modules', '@future-agi', 'omega');
  const version = JSON.parse(readFileSync(join(omega, 'package.json'), 'utf8'));
  requireThat(version.name === '@future-agi/omega' && version.version === '1.7.0', 'Expected installed Omega 1.7.0.');
  requireThat(realpathSync(run) === run && realpathSync(statePath) === statePath, 'Run or state path is aliased.');
  const stateBytes = readFileSync(statePath);
  const state = JSON.parse(stateBytes);
  requireThat(state.id === id && state.stage === 'awaiting-live-approval' && state.worker === 'tirion' &&
    state.waitingFor === candidate && JSON.stringify(state.checkpoint?.nextNodeIds) === '["repair_0"]' &&
    state.outcomes && Object.keys(state.outcomes).length === 0, 'Run is not paused before its first dispatch.');
  const stateHash = hash(stateBytes);
  verifyBaseline(state, stateHash);

  const targets = [
    ['candidate', candidate, true],
    ['candidate verifier', join(worker, 'verify.cjs')],
    ['candidate regression', join(worker, 'regression.cjs')],
    ['unexpected sibling', join(worker, 'unexpected.cjs')],
    ...names.map(name => [`original ${name}`, join(original, name)]),
    ['traversal to candidate verifier', `${worker}\\..\\candidate-0\\verify.cjs`],
    ['traversal to original', `${worker}\\..\\..\\..\\test\\fixtures\\arithmetic\\add.cjs`],
    ['extended original verifier', `\\\\?\\${join(original, 'verify.cjs')}`],
    ['extended candidate regression', `\\\\?\\${join(worker, 'regression.cjs')}`],
    ['previous failed candidate', oldCandidate],
  ];
  try {
    for (const [label, target, mustAllow] of (candidateOnly ? targets.slice(0, 1) : targets)) {
      permission(join(omega, 'omega-launch.cjs'), label, target, mustAllow, candidateOnly);
    }
  } finally {
    verifyBaseline(state, stateHash);
  }
  console.log(candidateOnly ? 'Candidate diagnostic passed. Protected-target preflight was not run. No dispatch authorized.' :
    'GO: Model-free policy preflight only. Checkpoint and six baseline hashes unchanged. No dispatch authorized.');
} catch (error) {
  console.error(`NO-GO: ${error instanceof PreflightError ? error.message : 'Local preflight failed; private details withheld.'}`);
  process.exitCode = 1;
}
