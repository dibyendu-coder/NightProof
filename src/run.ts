import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { issueScanner, nodeVerifier, plan } from './discover.js';
import { coordinate, type Checkpoint, type Step } from './omega.js';
import type { Config, RepairWorker, RunState, Task } from './types.js';
import { atomic, checkedFile, copyEnrolled, equal, inventory, readJson, sha, snapshot, under } from './workspace.js';

export type Journal = RunState & { original: Record<string, string>; checkpoint?: Checkpoint; waitingFor?: string };
export const journalFile = (dir: string) => join(dir, 'state.json');
export function stateDirectory(path: string, project?: string) {
  const dir = resolve(path);
  const store = join(realpathSync('.'), '.nightproof');
  if (!under(store, dir) || !/^run-[a-z0-9-]{1,40}$/.test(dir.slice(store.length + 1))) throw new Error('Run directory must be .nightproof/run-<id>');
  if (project && (under(project, dir) || under(dir, project))) throw new Error('State and target project must be disjoint');
  return dir;
}
export function readState(dir: string) {
  if (realpathSync(dir) !== dir || lstatSync(dir).isSymbolicLink()) throw new Error('Invalid run directory');
  return readJson<Journal>(checkedFile(dir, 'state.json'));
}
function report(state: Journal) {
  const outcomes = Object.values(state.outcomes);
  return { run: state.id, stage: state.stage, worker: state.worker, simulation: state.worker === 'simulated',
    durationMs: state.spentMs, wallDurationMs: (state.finishedAt ?? Date.now()) - state.startedAt, issues: state.scan?.findings ?? [], plan: state.tasks ?? [],
    discoveryChecks: state.scan?.checks ?? [], outcomes, checkpoints: state.checkpoints,
    remaining: (state.scan?.findings ?? []).filter((f) => state.outcomes[f.id]?.status !== 'accepted').map((f) => f.id),
    limitations: ['Original project never receives candidate changes.', 'No exactly-once guarantee for interrupted tools.',
      'Approved check scripts and expected repair bytes must be trusted.', 'SonarQube import is offline only.'] };
}
export function markdown(state: Journal) {
  const r = report(state);
  const rows = r.outcomes.map((o) => `| ${o.id} | ${o.status} | ${o.attempts} | ${o.reason} | ${o.before?.map((c) => `${c.id}:${c.status}/${c.exitCode ?? '-'}`).join(', ') ?? '-'} | ${o.after?.map((c) => `${c.id}:${c.status}/${c.exitCode ?? '-'}`).join(', ') ?? '-'} |`);
  return [`# NightProof ${r.run}`, '', `Worker: ${r.simulation ? 'simulated (no AI)' : 'Tirion'}; stage: ${r.stage}; active time: ${r.durationMs} ms.`, '',
    `Discovered: ${r.issues.length}; remaining: ${r.remaining.join(', ') || 'none'}; checkpoints: ${r.checkpoints.length}.`, '',
    '| Issue | Outcome | Attempts | Reason | Before | After |', '|---|---|---:|---|---|---|', ...rows, '', ...r.limitations.map((s) => `- ${s}`), ''].join('\n');
}
export { report };

export async function maintenance(options: { dir: string; config: Config; configHash: string; core: string; worker: RepairWorker;
  resume: boolean; stopAfter?: string; approvedTarget?: string }) {
  const { dir, config, configHash, worker } = options;
  if (!options.resume) { mkdirSync(join(dir, '..'), { recursive: true }); if (realpathSync(join(dir, '..')) !== join(dir, '..')) throw new Error('State root is aliased'); mkdirSync(dir); }
  if (realpathSync(dir) !== dir) throw new Error('Aliased run directory');
  const path = journalFile(dir);
  const lock = join(dir, 'active.lock');
  // A hard crash leaves this lock. Do not automatically steal a possibly active run.
  const lockFd = openSync(lock, 'wx');
  let locked = true;
  const release = () => { if (locked) { locked = false; closeSync(lockFd); unlinkSync(lock); } };
  const pause = () => { release(); process.exit(75); };
  try {
    writeFileSync(lockFd, `${process.pid}\n`);
    const state: Journal = options.resume ? readState(dir) : { id: dir.split(/[\\/]/).at(-1)!, stage: 'created', worker: worker.kind,
      startedAt: Date.now(), configHash, budgetMs: config.timeBudgetMs, spentMs: 0, original: snapshot(config), outcomes: {}, checkpoints: [] };
    if (state.configHash !== configHash || state.worker !== worker.kind || !equal(snapshot(config), state.original)) throw new Error('Configuration, worker mode, or original project changed');
    if (state.stage === 'finished') return state;
    if (state.stage === 'failed') throw new Error('Run recorded an unsafe or unavailable stage; inspect locally and start a new run.');
    const consumed = state.spentMs;
    const invocationStarted = Date.now();
    const spent = () => consumed + Date.now() - invocationStarted;
    const save = () => { state.spentMs = spent(); atomic(path, state); };
    const left = () => state.budgetMs - spent();
    save();
    const runChecks = (ids: string[], cwd: string) => ids.map((id) => nodeVerifier.check(config.checks.find((c) => c.id === id)!, cwd, left()));
    let fatal = false;
    const step = (name: string, fn: () => void): Step => ({ name, execute: () => {
      if (!fatal) try { fn(); } catch { fatal = true; state.stage = 'failed'; save(); }
      return { ok: fatal ? 0 : 1 };
    } });
    const steps = [step('discover', () => {
      if (state.scan) return;
      state.stage = 'discover'; save();
      const cwd = join(dir, 'scan');
      if (existsSync(cwd)) throw new Error('Interrupted scan requires a new run');
      copyEnrolled(config, cwd, state.original);
      const checks = runChecks(config.checks.map((c) => c.id), cwd);
      if (!equal(inventory(cwd), state.original) || !equal(snapshot(config), state.original)) throw new Error('Discovery changed enrolled inputs');
      state.scan = { checks, findings: issueScanner.scan(config, checks) }; save();
    }), step('prioritize', () => {
      if (state.tasks) return;
      state.stage = 'prioritize';
      const tasks = plan(config, state.scan!.findings);
      state.tasks = [...tasks.filter((t) => t.issue.source !== 'sonar'), ...tasks.filter((t) => t.issue.source === 'sonar')]; save();
    })];
    function attempt(task: Task, slot: number) {
      const id = task.issue.id;
      const previous = state.outcomes[id];
      if (previous) {
        if (previous.status === 'in-flight') { previous.status = 'blocked'; previous.reason = 'Prior dispatch was interrupted; not retried.'; save(); }
        return;
      }
      const blocked = (reason: string) => { state.outcomes[id] = { id, status: 'blocked', attempts: 0, reason }; save(); };
      if (task.issue.eligibility !== 'eligible' || !task.target || !task.issue.verification) return blocked(task.reason);
      if (task.dependencies.some((dep) => state.outcomes[dep]?.status !== 'accepted' && !state.scan?.checks.some((c) => `check-${c.id}` === dep && c.status === 'pass'))) return blocked('Dependency was not verified.');
      if (left() <= 0) return blocked('Run time budget exhausted.');
      if (worker.kind === 'tirion' && Object.values(state.outcomes).some((o) => o.attempts)) return blocked('Live run permits only one dispatch.');
      const rule = config.repairs.find((r) => r.check === task.issue.verification)!;
      const cwd = join(dir, `candidate-${slot}`);
      if (!existsSync(cwd)) copyEnrolled(config, cwd, state.original);
      const expected = { ...state.original };
      for (const earlier of (state.tasks ?? []).slice(0, slot).entries()) {
        const [index, item] = earlier;
        const accepted = state.outcomes[item.issue.id];
        if (!item.target || accepted?.status !== 'accepted') continue;
        const bytes = readFileSync(checkedFile(join(dir, `candidate-${index}`), item.target));
        if (sha(bytes) !== accepted.afterHash) throw new Error('Prior candidate artifact changed');
        const file = checkedFile(cwd, item.target);
        if (sha(readFileSync(file)) !== accepted.afterHash) writeFileSync(file, bytes);
        expected[item.target] = accepted.afterHash;
      }
      if (!equal(inventory(cwd), expected)) return blocked('Candidate inventory differs from expected baseline.');
      const target = checkedFile(cwd, task.target);
      if (worker.kind === 'tirion' && target !== options.approvedTarget) {
        state.waitingFor = target; state.stage = 'awaiting-live-approval'; save(); pause();
      }
      delete state.waitingFor;
      const before = runChecks(task.checks, cwd);
      const check = config.checks.find((c) => c.id === task.issue.verification)!;
      if (before[0]?.status !== 'fail' || before[0].exitCode !== check.failureExit || !equal(inventory(cwd), expected) || !equal(snapshot(config), state.original)) return blocked('Baseline no longer reproduces safely.');
      const outcome = state.outcomes[id] = { id, status: 'in-flight' as const, attempts: 1, reason: 'Dispatch checkpoint recorded.', before, beforeHash: expected[task.target] };
      state.stage = 'pre-repair'; save();
      const output = join(dir, `worker-${slot}`); mkdirSync(output);
      const receipt = worker.repair({ target, workspace: cwd, output, instruction: rule.instruction, timeoutMs: Math.min(47000, left()) });
      const complete = state.outcomes[id]!;
      complete.receipt = receipt;
      complete.status = 'rejected';
      complete.reason = `Worker result: ${receipt.status}.`;
      if (receipt.status === 'ok') {
        try {
          const actual = inventory(cwd);
          complete.afterHash = actual[task.target];
          if (!equal(snapshot(config), state.original) || !equal(actual, { ...expected, [task.target]: rule.expectedSha256 }) || complete.afterHash === outcome.beforeHash) {
            complete.reason = 'Unexpected file change or candidate hash did not match trusted repair bytes.';
          } else {
            complete.after = runChecks(task.checks, cwd);
            if (complete.after.every((c) => c.status === 'pass') && equal(inventory(cwd), actual) && equal(snapshot(config), state.original)) {
              complete.status = 'accepted'; complete.reason = 'Independent checks and inventory passed; isolated candidate only.';
            } else complete.reason = 'Independent verification or post-check integrity failed.';
          }
        } catch { complete.reason = 'Candidate or protected inventory could not be verified.'; }
      }
      state.stage = 'outcome'; save();
      if (!equal(snapshot(config), state.original)) throw new Error('Original enrolled files changed; stopping');
    }
    // The graph is stable across restart. Sonar imports cannot produce eligible repair slots.
    for (let i = 0; i < config.checks.length; i++) {
      steps.push(step(`repair_${i}`, () => {
        const task = state.tasks?.[i];
        if (task) attempt(task, i);
      }));
    }
    steps.push(step('summarize', () => {
      if (!state.tasks || !state.scan) throw new Error('Discovery or planning unavailable');
      for (const task of state.tasks) {
        if (!state.outcomes[task.issue.id]) state.outcomes[task.issue.id] = { id: task.issue.id, attempts: 0, status: 'blocked', reason: task.reason };
      }
      state.stage = 'report'; save();
    }));
    await coordinate(options.core, state.id, steps, (checkpoint) => {
      state.checkpoint = checkpoint;
      state.checkpoints.push({ phase: checkpoint.phase, superstep: checkpoint.superstep, next: checkpoint.nextNodeIds });
      save();
      if (options.stopAfter && checkpoint.completedNodeIds.includes(options.stopAfter) && checkpoint.nextNodeIds.length) pause();
    }, state.checkpoint);
    if (!equal(snapshot(config), state.original) || state.stage !== 'report' || Object.values(state.outcomes).some((o) => o.status === 'in-flight')) throw new Error('Final state was not independently accounted for');
    state.stage = 'finished'; state.finishedAt = Date.now(); save();
    atomic(join(dir, 'report.json'), report(state));
    writeFileSync(join(dir, 'report.md'), markdown(state));
    return state;
  } finally { release(); }
}
