import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadConfig } from './config.js';
import { issueScanner, nodeVerifier, plan } from './discover.js';
import { maintenance, markdown, readState, report, stateDirectory } from './run.js';
import { simulatedWorker, tirionWorker } from './worker.js';
import { checkedFile, copyEnrolled, equal, inventory, readJson, sha, snapshot, under } from './workspace.js';

function options(args: string[]) {
  const flags = new Map<string, string>();
  const allowed = new Set(['--config', '--project', '--run', '--omega-core', '--simulate', '--live-target', '--stop-after', '--approve-checks', '--json']);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!allowed.has(arg) || flags.has(arg)) throw new Error('Unknown or duplicate option');
    const value = ['--approve-checks', '--json'].includes(arg) ? 'yes' : args[++i];
    if (!value || value.startsWith('--')) throw new Error('Option requires a value');
    flags.set(arg, value);
  }
  return flags;
}
const output = (value: unknown) => console.log(JSON.stringify(value, null, 2));
async function main([command, ...args]: string[]) {
  if (!command || command === 'help') { console.log('NightProof: init, scan, plan, start, status, resume, report. See docs/cli-usage.md.'); return; }
  const flags = options(args);
  const required = (key: string) => { const value = flags.get(key); if (!value) throw new Error(`Specify ${key}`); return value; };
  if (command === 'init') {
    const file = required('--config');
    const project = required('--project');
    writeFileSync(file, JSON.stringify({ project, files: [], checks: [], regressions: [], repairs: [], timeBudgetMs: 600000 }, null, 2) + '\n', { flag: 'wx' });
    console.log('Configuration template created. Enroll files and trusted checks before running.'); return;
  }
  if (command === 'status' || command === 'report') {
    const state = readState(stateDirectory(required('--run')));
    if (command === 'status') output({ id: state.id, stage: state.stage, waitingFor: state.waitingFor, next: state.checkpoint?.nextNodeIds ?? [], outcomes: state.outcomes });
    else if (flags.has('--json')) output(report(state)); else console.log(markdown(state));
    return;
  }
  if (!['scan', 'plan', 'start', 'resume'].includes(command)) throw new Error('Unknown command');
  const file = required('--config');
  if (!flags.has('--approve-checks')) throw new Error('Explicit --approve-checks required for trusted enrolled scripts');
  const config = loadConfig(file);
  if (command === 'scan' || command === 'plan') {
    const root = join(realpathSync('.'), '.nightproof');
    if (under(root, config.project) || under(config.project, root)) throw new Error('State and target project must be disjoint');
    mkdirSync(root, { recursive: true });
    if (realpathSync(root) !== root) throw new Error('Aliased state root');
    const dir = mkdtempSync(join(root, 'scan-'));
    const expected = snapshot(config);
    const cwd = join(dir, 'input');
    copyEnrolled(config, cwd, expected);
    const start = Date.now();
    const checks = config.checks.map((c) => nodeVerifier.check(c, cwd, config.timeBudgetMs - (Date.now() - start)));
    if (!equal(expected, inventory(cwd)) || !equal(expected, snapshot(config))) throw new Error('Discovery changed enrolled inputs');
    const findings = issueScanner.scan(config, checks);
    output(command === 'plan' ? plan(config, findings) : { checks, findings }); return;
  }
  const core = realpathSync(required('--omega-core'));
  const version = readJson<{ name: string; version: string }>(join(dirname(core), 'package.json'));
  if (core.split(/[\\/]/).at(-1) !== 'hub-core.mjs' || version.name !== '@future-agi/omega' || version.version !== '1.7.0') throw new Error('Use the trusted installed Omega 1.7.0 hub-core.mjs');
  const omegaEntry = checkedFile(dirname(core), 'omega-launch.cjs');
  const dir = stateDirectory(required('--run'), config.project);
  const simulation = flags.get('--simulate');
  const existing = command === 'resume' ? readState(dir) : undefined;
  const approvedTarget = flags.get('--live-target');
  if (simulation && !['success', 'wrong', 'extra', 'protected', 'timeout', 'missing', 'auth'].includes(simulation)) throw new Error('Unsupported simulation');
  if (approvedTarget && (simulation || existing?.worker !== 'tirion' || existing.waitingFor !== approvedTarget)) {
    throw new Error('Live target must exactly match a prepared paused run after operator policy preflight');
  }
  if (!existsSync(omegaEntry)) throw new Error('Installed Omega entrypoint is missing');
  const cfgHash = sha(JSON.stringify([readFileSync(file, 'utf8'), config.project, core, simulation ?? null,
    config.sonar ? sha(readFileSync(config.sonar.importFile)) : null]));
  const worker = simulation ? simulatedWorker(simulation) : tirionWorker(omegaEntry, approvedTarget ?? '');
  const stopAfter = flags.get('--stop-after');
  if (stopAfter && !/^(prioritize|repair_\d+)$/.test(stopAfter)) throw new Error('Unsupported stop point');
  const state = await maintenance({ dir, config, core, worker, configHash: cfgHash, resume: command === 'resume', stopAfter, approvedTarget });
  output({ id: state.id, stage: state.stage, worker: state.worker, outcomes: Object.values(state.outcomes).map(({ id, status, reason }) => ({ id, status, reason })) });
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  if (/^[\w .<>()/-]{1,130}$/.test(message)) console.error(`NightProof: ${message}`);
  else console.error('NightProof: operation failed; raw diagnostics withheld.');
  process.exitCode = 1;
});
