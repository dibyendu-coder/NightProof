import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { loadConfig } from './config.js';
import { issueScanner, nodeVerifier, plan } from './discover.js';
import { resolveGitExecutable } from './git.js';
import { coordinate, type Checkpoint } from './omega.js';
import { stateDirectory } from './run.js';
import type { CheckResult, Config } from './types.js';
import { atomic, checkedFile, copyEnrolled, equal, inventory, readJson, sha, snapshot } from './workspace.js';

const sixHours = 21_600_000;
const eventStart = Date.parse('2026-12-16T18:31:00Z');
const eventEnd = Date.parse('2026-12-23T18:29:00Z');
const now = () => new Date().toISOString();
const cpu = () => process.cpuUsage();
const pathOf = (dir: string) => join(dir, 'watch.json');

type Health = { head: string | null; stagedChanges: number | null; tracked: 'ok' | 'unavailable'; inputs: 'unchanged' | 'changed' | 'unavailable' };
type Issue = { id: string; source: string; severity: string; score: number; eligibility: string; disposition: 'deferred' | 'blocked'; fingerprint: string };
type Cycle = { number: number; checkpoint?: Checkpoint; health?: Health; checks?: CheckResult[]; issues?: Issue[];
  skipped?: string; outcome?: 'complete' | 'error' };
type Event = { timestamp: string; elapsedMs: number; segment: number; kind: string; cycle?: number; details?: unknown };
type Journal = {
  version: 1; id: string; settingsHash: string; startedAt: string; endedAt?: string; state: 'running' | 'finished' | 'error';
  elapsedMs: number; segment: number; recovered: boolean; gapDetected: boolean; durationMs: number; intervalMs: number; short: boolean;
  original: Record<string, string>; current?: Cycle; completed: number; errors: number; latest: Issue[]; events: Event[];
};

function safeRead(dir: string) {
  const path = pathOf(dir);
  if (!lstatSync(path).isFile() || lstatSync(path).nlink !== 1 || realpathSync(path) !== path) throw new Error('Unsafe watch journal');
  const state = readJson<Journal>(path);
  if (state.version !== 1 || state.id !== basename(dir)) throw new Error('Invalid watch journal');
  return state;
}

// Serialize lease acquisition/takeover; do not silently clear an abandoned guard.
function lease(dir: string, recoverPid?: number) {
  const guardPath = join(dir, 'acquire.lock');
  const guard = openSync(guardPath, 'wx', 0o600);
  const lock = join(dir, 'watch.lock.json');
  try {
    if (existsSync(lock)) {
      const held = readJson<{ pid: number }>(checkedFile(dir, 'watch.lock.json'));
      if (recoverPid === undefined || held.pid !== recoverPid) throw new Error('Watch locked; use only the verified stopped PID');
      try { process.kill(held.pid, 0); throw new Error('Watch owner still alive'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
    } else if (recoverPid !== undefined) throw new Error('No interrupted watch lease to recover');
    atomic(lock, { pid: process.pid, startedAt: now() });
  } finally {
    closeSync(guard);
    unlinkSync(guardPath);
  }
  return () => unlinkSync(lock);
}

function repositoryHealth(root: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(systemroot|windir|path|pathext|temp|tmp)$/i.test(key)));
  const executable = resolveGitExecutable();
  function git(args: string[]) {
    if (!executable) return null;
    const result = spawnSync(executable, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, env, encoding: 'utf8', timeout: 5000, maxBuffer: 256 * 1024, windowsHide: true,
    });
    return !result.error && result.status === 0 ? result.stdout : null;
  }
  const head = git(['rev-parse', '--verify', 'HEAD'])?.trim() ?? '';
  // Inspect the index against HEAD, not the worktree: Git must not run content filters.
  const index = git(['diff', '--cached', '--name-only', '-z', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '--no-renames', 'HEAD', '--']);
  return { head: /^[a-f0-9]{40,64}$/.test(head) ? head : null, stagedChanges: index === null ? null : index.split('\0').filter(Boolean).length,
    tracked: head && index !== null ? 'ok' : 'unavailable' } as const;
}

function issueRows(config: Config, results: CheckResult[]): Issue[] {
  return plan(config, issueScanner.scan(config, results)).map(({ issue, score }) => ({
    id: issue.id, source: issue.source, severity: issue.severity, score, eligibility: issue.eligibility,
    disposition: issue.eligibility === 'blocked' ? 'blocked' : 'deferred',
    fingerprint: sha(JSON.stringify([issue.source, issue.severity, issue.description, issue.evidence, issue.file, issue.eligibility, score])),
  }));
}

function reconcile(previous: Issue[], current: Issue[]) {
  return {
    new: current.filter(row => !previous.some(old => old.id === row.id)).map(row => row.id),
    changed: current.filter(row => previous.some(old => old.id === row.id && old.fingerprint !== row.fingerprint)).map(row => row.id),
    resolved: previous.filter(row => !current.some(next => next.id === row.id)).map(row => row.id),
  };
}

async function runWatch(mode: string, dir: string, configFile: string, core: string, duration: number, interval: number, short: boolean, recoverPid?: number) {
  const config = loadConfig(configFile);
  if (!config.checks.length || config.checks.length > 16 || config.files.length > 64) throw new Error('Watch requires one to sixteen approved checks and at most 64 files');
  if (config.sonar && lstatSync(config.sonar.importFile).size > 1024 * 1024) throw new Error('Sonar data exceeds watch limit');
  const settingsHash = sha(JSON.stringify([readFileSync(configFile, 'utf8'), config.project, core, sha(readFileSync(core))]));
  if (mode === 'start') {
    mkdirSync(dirname(dir), { recursive: true });
    if (realpathSync(dirname(dir)) !== dirname(dir)) throw new Error('Aliased watch state root');
    mkdirSync(dir, { mode: 0o700 });
  }
  if (realpathSync(dir) !== dir) throw new Error('Aliased watch directory');
  const unlock = lease(dir, recoverPid);
  const sealed = join(dir, 'approved-input');
  try {
    const state: Journal = mode === 'resume' ? safeRead(dir) : {
      version: 1, id: basename(dir), settingsHash, startedAt: now(), state: 'running', elapsedMs: 0, segment: 0,
      recovered: false, gapDetected: false, durationMs: duration, intervalMs: interval, short, original: snapshot(config),
      completed: 0, errors: 0, latest: [], events: [],
    };
    if (state.settingsHash !== settingsHash || state.state !== 'running') throw new Error('Watch settings changed or watch already ended');
    return await supervise({ state, config, configFile, core, dir, sealed, resumed: mode === 'resume', recoverPid });
  } finally { unlock(); }
}

interface Context {
  state: Journal; config: Config; configFile: string; core: string; dir: string; sealed: string; resumed: boolean; recoverPid: number | undefined;
}

async function supervise({ state, config, configFile, core, dir, sealed, resumed, recoverPid }: Context) {
  const offset = state.elapsedMs;
  const boot = performance.now();
  const elapsed = () => offset + Math.floor(performance.now() - boot);
  const startCpu = cpu();
  const maxChecksMs = Math.min(config.timeBudgetMs, 60_000);
  let journalFailure: { cause: unknown } | undefined;
  function event(kind: string, details?: unknown, cycle?: number) {
    if (journalFailure) throw journalFailure.cause;
    state.elapsedMs = elapsed();
    state.events.push({ timestamp: now(), elapsedMs: state.elapsedMs, segment: state.segment, kind, cycle, details });
    try { atomic(pathOf(dir), state); }
    catch (cause) { journalFailure = { cause }; throw cause; }
  }
  function requireJournal() {
    if (journalFailure) throw journalFailure.cause;
  }
  state.segment++;
  if (resumed) state.recovered = true;
  event(resumed ? 'process_recovered' : 'watch_started', {
    priorPid: recoverPid, pid: process.pid, omegaVersion: '1.7.0', modelRequests: 0, workerDispatches: 0,
    next: state.current?.checkpoint?.nextNodeIds ?? [], replay: 'Only uncheckpointed read-only checks can repeat',
  });
  try {
    if (!existsSync(sealed) && !resumed) copyEnrolled(config, sealed, state.original);
    if (!equal(inventory(sealed), state.original)) throw new Error('Approved snapshot is unavailable or changed');
    for (;;) {
      const cycle = state.current ?? { number: state.completed + 1 };
      if (!state.current) {
        state.current = cycle;
        event('cycle_started', { resumedCheckpoint: false }, cycle.number);
      }
      await sweep(cycle);
      if (elapsed() >= state.durationMs) break;
      const target = Math.min(state.durationMs, (Math.floor(elapsed() / state.intervalMs) + 1) * state.intervalMs);
      const remaining = Math.max(0, target - elapsed());
      const waitingSince = Date.now();
      event('scheduled_wait', { nextSweepAt: new Date(waitingSince + remaining).toISOString() });
      await wait(remaining);
      if (elapsed() - target > 60_000 || Math.abs(Date.now() - waitingSince - remaining) > 60_000) {
        state.gapDetected = true;
        event('schedule_gap', { qualification: 'not eligible for uninterrupted evidence' });
      }
    }
    state.state = 'finished';
    state.endedAt = now();
    const usage = process.cpuUsage(startCpu);
    event('watch_finished', { modelRequests: 0, workerDispatches: 0, processCpuUs: usage.user + usage.system,
      processRssBytes: process.memoryUsage.rss(), completedCycles: state.completed, errors: state.errors });
  } catch {
    // Do not publish later events after an uncommitted journal operation.
    requireJournal();
    state.state = 'error';
    state.endedAt = now();
    state.errors++;
    event('watch_failed', { classification: 'workflow, input integrity or persistence failure' }, state.current?.number);
    throw new Error('Watch failed; inspect private watch status');
  }

  async function sweep(cycle: Cycle) {
    const number = cycle.number;
    const step = (name: string, fn: () => void) => ({ name, execute: () => {
      fn();
      return { ok: 1 };
    } });
    const steps = [step('watch_inspect', () => {
      let inputs: Health['inputs'];
      try { inputs = equal(snapshot(config), state.original) ? 'unchanged' : 'changed'; }
      catch { inputs = 'unavailable'; }
      cycle.health = { ...repositoryHealth(realpathSync('.')), inputs };
      event('repository_inspected', cycle.health, number);
    }), step('watch_check', () => {
      if (cycle.health?.inputs !== 'unchanged' || !equal(inventory(sealed), state.original)) {
        cycle.skipped = 'Inputs differ from the approved snapshot or are unavailable; checks deferred';
        return;
      }
      // Do not execute reviewed bytes with an unreviewed configuration or from changed originals.
      if (sha(JSON.stringify([readFileSync(configFile, 'utf8'), config.project, core, sha(readFileSync(core))])) !== state.settingsHash ||
          !equal(snapshot(config), state.original)) {
        cycle.skipped = 'Inputs or settings changed after inspection; checks deferred';
        return;
      }
      const began = performance.now();
      cycle.checks = config.checks.map(command => {
        if (!equal(inventory(sealed), state.original)) throw new Error('Approved snapshot changed during checks');
        event('check_started', { id: command.id, timeoutMs: command.timeoutMs }, number);
        const result = nodeVerifier.check(command, sealed, Math.max(0, Math.floor(maxChecksMs - (performance.now() - began))));
        event('check_returned', result, number);
        return result;
      });
      if (!equal(inventory(sealed), state.original)) throw new Error('Approved snapshot changed during checks');
    }), step('watch_triage', () => {
      if (!cycle.checks || cycle.checks.some(result => result.status === 'unavailable' || result.status === 'timeout')) {
        cycle.skipped ??= 'A check timed out or was unavailable; prior issue state retained';
        return;
      }
      if (config.sonar && lstatSync(config.sonar.importFile).size > 1024 * 1024) {
        cycle.skipped = 'Offline Sonar input exceeds watch limit; prior issue state retained';
        return;
      }
      cycle.issues = issueRows(config, cycle.checks);
    })];
    try {
      if (cycle.checkpoint?.phase !== 'finished') await coordinate(core, `${state.id}-cycle-${number}`, steps, checkpoint => {
        cycle.checkpoint = checkpoint;
        event('omega_checkpoint', { phase: checkpoint.phase, superstep: checkpoint.superstep, next: checkpoint.nextNodeIds,
          completed: checkpoint.completedNodeIds }, number);
      }, cycle.checkpoint);
      if (cycle.checkpoint?.phase !== 'finished') throw new Error('Missing final checkpoint');
      cycle.outcome = cycle.skipped || cycle.health?.tracked !== 'ok' ? 'error' : 'complete';
    } catch {
      requireJournal();
      cycle.outcome = 'error';
      cycle.skipped = 'A workflow or input guard failed; inspect private state';
    }
    if (cycle.outcome === 'error') state.errors++;
    const delta = cycle.outcome === 'complete' && cycle.issues ? reconcile(state.latest, cycle.issues) : null;
    if (delta && cycle.issues) state.latest = cycle.issues;
    state.completed++;
    delete state.current;
    event('cycle_finished', { outcome: cycle.outcome, health: cycle.health, checks: cycle.checks, skipped: cycle.skipped,
      issues: cycle.outcome === 'complete' ? cycle.issues : undefined, delta, workerDispatches: 0 }, number);
  }
}

function summary(state: Journal) {
  return {
    run: state.id, stage: state.state, startedAt: state.startedAt, endedAt: state.endedAt ?? null,
    monotonicElapsedMs: state.elapsedMs, completedCycles: state.completed, errorCycles: state.errors,
    runtime: 'Omega 1.7.0', modelRequests: 0, workerDispatches: 0, validationOnly: state.short,
    recovered: state.recovered, scheduleGapDetected: state.gapDetected, intervalMs: state.intervalMs,
    sixHourEvidenceCandidate: !state.short && state.state === 'finished' && !state.recovered && !state.gapDetected &&
      state.errors === 0 && state.completed >= 2 && state.elapsedMs >= sixHours && Date.parse(state.startedAt) >= eventStart &&
      Date.parse(state.endedAt ?? '') <= eventEnd,
    activeCycle: state.current?.number ?? null, next: state.current?.checkpoint?.nextNodeIds ?? [],
    open: state.latest.map(({ fingerprint, ...row }) => row),
  };
}

function options(args: string[]) {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const key = args[i]!;
    if (options.has(key) || !['--run', '--config', '--omega-core', '--approve-checks', '--interval-ms', '--validation-ms', '--recover-pid'].includes(key)) throw new Error('Unknown or duplicate watch option');
    const value = key === '--approve-checks' ? 'yes' : args[++i];
    if (!value || value.startsWith('--')) throw new Error('Watch option requires a value');
    options.set(key, value);
  }
  return options;
}

async function main(mode: string | undefined, args: string[]) {
  if (!mode || mode === 'help') { console.log('NightProof watch: start, resume, status, evidence. See docs/phase-2-watch.md.'); return; }
  const flags = options(args);
  function required(key: string) {
    const value = flags.get(key);
    if (!value) throw new Error(`Specify ${key}`);
    return value;
  }
  function int(key: string, min: number, max: number) {
    const value = flags.get(key);
    if (value === undefined) return undefined;
    const n = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) throw new Error('Watch option outside permitted range');
    return n;
  }
  if (!['start', 'resume', 'status', 'evidence'].includes(mode)) throw new Error('Unsupported watch command');
  const run = required('--run');
  if (mode === 'status' || mode === 'evidence') {
    if (flags.size !== 1) throw new Error('Status and evidence accept only --run');
    const dir = stateDirectory(run);
    if (realpathSync(dir) !== dir) throw new Error('Aliased watch directory');
    const state = safeRead(dir);
    const result = summary(state);
    if (mode === 'status') console.log(JSON.stringify(result, null, 2));
    else console.log(JSON.stringify({ ...result, events: state.events.map(event => {
      if (event.kind !== 'process_recovered' && event.kind !== 'watch_started') return event;
      const { pid, priorPid, ...details } = event.details as { pid?: number; priorPid?: number };
      return { ...event, details };
    }) }, null, 2));
    return;
  }
  required('--approve-checks');
  const file = realpathSync(required('--config'));
  const dir = stateDirectory(run, loadConfig(file).project);
  const core = realpathSync(required('--omega-core'));
  const pkg = readJson<{ name: string; version: string }>(join(dirname(core), 'package.json'));
  if (basename(core) !== 'hub-core.mjs' || pkg.name !== '@future-agi/omega' || pkg.version !== '1.7.0') throw new Error('Use trusted installed Omega 1.7.0');
  const shortMs = int('--validation-ms', 1_000, 60_000);
  const recoverPid = int('--recover-pid', 1, 2_147_483_647);
  if (mode === 'resume' && (flags.has('--interval-ms') || shortMs !== undefined) || mode === 'start' && recoverPid !== undefined) throw new Error('Options cannot change an existing schedule');
  const interval = int('--interval-ms', shortMs === undefined ? 60_000 : 1_000, 900_000) ?? (shortMs === undefined ? 600_000 : 1_000);
  await runWatch(mode, dir, file, core, shortMs ?? sixHours, interval, shortMs !== undefined, recoverPid);
  console.log(JSON.stringify(summary(safeRead(dir))));
}

main(process.argv[2], process.argv.slice(3)).catch((error: unknown) => {
  const message = error instanceof Error && !(error as NodeJS.ErrnoException).code && /^[\w .()-]{1,120}$/.test(error.message) ? error.message : 'Operation failed; local details withheld';
  console.error(`NightProof watch: ${message}`);
  process.exitCode = 1;
});
