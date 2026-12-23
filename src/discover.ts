import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relativeFile, object } from './config.js';
import { sha } from './workspace.js';
import type { CheckResult, Config, Finding, ScanAdapter, Severity, Task, Verifier } from './types.js';

export const nodeVerifier: Verifier = { check(command, cwd, budgetMs) {
  const now = Date.now();
  if (budgetMs <= 0) return { id: command.id, exitCode: null, status: 'timeout', durationMs: 0 };
  // Approved scripts are trusted code. Never inherit OAuth variables or NODE_OPTIONS.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(systemroot|windir|path|pathext)$/i.test(key)));
  const out = spawnSync(process.execPath, ['--', ...command.args], { cwd, env, windowsHide: true,
    stdio: 'ignore', timeout: Math.min(command.timeoutMs, budgetMs), killSignal: 'SIGKILL' });
  return { id: command.id, exitCode: out.status, durationMs: Date.now() - now,
    status: (out.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' ? 'timeout' : out.error || out.status === null ? 'unavailable' : out.status === 0 ? 'pass' : 'fail' };
} };

const severity: Record<string, Severity> = { BLOCKER: 'critical', CRITICAL: 'high', MAJOR: 'medium', MINOR: 'low', INFO: 'low' };
export function normalizeSonar(input: unknown, origin: 'synthetic' | 'exported'): Finding[] {
  const list = object(input).issues;
  if (!Array.isArray(list) || list.length > 256) throw new Error('Expected bounded Sonar issues array');
  const seen = new Set<string>();
  return list.map((value) => {
    const r = object(value);
    if (typeof r.key !== 'string' || !r.key || typeof r.rule !== 'string' || typeof r.message !== 'string' ||
        typeof r.component !== 'string' || typeof r.severity !== 'string' || !Object.hasOwn(severity, r.severity)) throw new Error('Malformed Sonar issue');
    const id = `sonar-${sha(r.key).slice(0, 20)}`;
    if (seen.has(id)) throw new Error('Duplicate Sonar issue');
    seen.add(id);
    let file: string | null = null;
    try { file = relativeFile(r.component.slice(r.component.indexOf(':') + 1)); } catch { /* Evidence stays non-actionable. */ }
    const safeRule = /^[\w:-]{1,100}$/.test(r.rule) ? r.rule : 'omitted';
    // Only synthetic data carries message text. Exported messages can contain source excerpts or secrets.
    return { id, source: 'sonar', severity: severity[r.severity]!, file,
      description: origin === 'synthetic' ? r.message.slice(0, 300) : 'Imported SonarQube finding; inspect the original export locally.',
      evidence: `${origin} SonarQube import; rule ${safeRule}${Number.isSafeInteger(r.line) && Number(r.line) > 0 ? `, line ${r.line}` : ''}`,
      verification: null, confidence: 'low', eligibility: 'blocked' };
  });
}
export const issueScanner: ScanAdapter = { scan(config, results) {
  const findings: Finding[] = [];
  for (const result of results) {
    if (result.status === 'pass') continue;
    const command = config.checks.find((c) => c.id === result.id)!;
    const reproduced = result.status === 'fail' && result.exitCode === command.failureExit;
    findings.push({ id: `check-${command.id}`, source: command.kind, severity: command.kind === 'lint' ? 'medium' : 'high',
      file: command.file ?? null, description: `Approved ${command.kind} check ${command.id} did not pass`,
      evidence: `${result.status}; exit ${result.exitCode ?? 'none'}`, verification: reproduced ? command.id : null,
      confidence: reproduced ? 'high' : 'low', eligibility: reproduced && command.file ? 'approval-required' : 'blocked' });
  }
  if (config.sonar) findings.push(...normalizeSonar(JSON.parse(readFileSync(config.sonar.importFile, 'utf8')), config.sonar.origin));
  return findings;
} };
const ranks: Record<Severity, number> = { critical: 40, high: 30, medium: 20, low: 10 };
export function plan(config: Config, findings: Finding[]): Task[] {
  const tasks: Task[] = findings.map((finding) => {
    const rule = config.repairs.find((r) => r.check === finding.verification);
    const eligibility = !finding.verification || !finding.file ? 'blocked' : !rule || rule.risk === 'high' || rule.complexity === 'large' ? 'approval-required' : 'eligible';
    const reason = eligibility === 'eligible' ? 'Reproduced failure, exact target and expected bytes, low risk and small scope.' : eligibility === 'blocked'
      ? 'No reproducible attributed verification condition.' : 'Missing exact repair rule or the configured scope exceeds autonomous policy.';
    return { issue: { ...finding, eligibility }, target: rule?.file ?? null,
      checks: finding.verification ? [...new Set([finding.verification, ...config.regressions])] : [],
      dependencies: rule?.dependsOn.map((d) => `check-${d}`) ?? [], maxAttempts: 1, timeoutMs: 45000,
      stopConditions: ['budget exceeded', 'approval missing', 'worker failed', 'unexpected file change', 'verification failed'],
      approval: 'Approve checks; live worker additionally requires exact child-policy preflight and target approval.',
      score: ranks[finding.severity] + (finding.confidence === 'high' ? 10 : 0) + (finding.verification ? 5 : 0) +
        (rule?.complexity === 'small' ? 3 : 0) - (rule?.risk === 'high' ? 20 : 0), reason };
  });
  const ordered: Task[] = [];
  tasks.sort((a, b) => b.score - a.score || (a.issue.id < b.issue.id ? -1 : 1));
  while (tasks.length) {
    const i = tasks.findIndex((t) => t.dependencies.every((d) => !tasks.some((candidate) => candidate.issue.id === d)));
    if (i < 0) {
      for (const task of tasks) ordered.push({ ...task, issue: { ...task.issue, eligibility: 'blocked' }, reason: 'Dependency cycle or dependency on a cycle.' });
      break;
    }
    ordered.push(tasks.splice(i, 1)[0]!);
  }
  return ordered;
}
