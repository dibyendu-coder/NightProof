import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Receipt, RepairWorker } from './types.js';

// This worker is test instrumentation, not an AI repair. Never select it implicitly.
export function simulatedWorker(mode = 'success'): RepairWorker {
  return { kind: 'simulated', repair({ target, workspace }) {
    const now = Date.now();
    if (mode === 'timeout' || mode === 'missing' || mode === 'auth') return { worker: 'simulated', status: mode, durationMs: 0, exitCode: null };
    const old = readFileSync(target, 'utf8');
    const next = mode === 'wrong' ? old.replace('a - b', 'a * b') : old.replace('a - b', 'a + b');
    writeFileSync(target, next);
    if (mode === 'extra') writeFileSync(join(workspace, 'unexpected.txt'), 'simulated unauthorized write');
    if (mode === 'protected') writeFileSync(join(workspace, 'verify.cjs'), 'process.exitCode = 0;\n');
    return { worker: 'simulated', status: 'ok', durationMs: Date.now() - now, exitCode: 0 };
  } };
}

// Entrypoint from the installed npm distribution's omega.cmd shim.
// Run through Node directly, not a shell (paths and task are separate argv values).
export function tirionWorker(omegaEntry: string, approvedTarget: string): RepairWorker {
  return { kind: 'tirion', repair(request) {
    const now = Date.now();
    const receipt = (status: Receipt['status'], exitCode: number | null = null, omegaExit: number | null = null): Receipt =>
      ({ worker: 'tirion', status, durationMs: Date.now() - now, exitCode, omegaExit });
    if (!isAbsolute(request.target) || request.target !== approvedTarget || request.timeoutMs <= 0) return receipt('permission');
    const childTimeout = Math.min(45, Math.floor((request.timeoutMs - 2000) / 1000));
    if (childTimeout < 1) return receipt('timeout');
    const child = ['--prompt', '-', '--mode', 'build', '--access', 'manual', '--prompt-permission-mode', 'fail-on-ask',
      '--shell-sandbox', 'required', '--allow-tool', 'apply_patch', '--no-subagents', '--no-memory-auto-save',
      '--session-storage-dir', join(request.output, 'tirion-sessions'), '--timeout', String(childTimeout), '--max-model-requests', '3', '--format', 'result-json'];
    const task = `Use apply_patch for an exact text edit to ${request.target} only. No aliases, other files, shell commands, or child agents. ${request.instruction}`;
    const argv = ['subagent', 'run', '--command', 'tirion', '--cwd', request.workspace, '--task', task,
      '--store', join(request.output, 'omega-sessions.json'), '--timeout-ms', String(Math.min(60000, request.timeoutMs - 500)), '--max-depth', '1', '--json',
      ...child.flatMap((arg) => ['--arg', arg])];
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(path|pathext|systemroot|windir|appdata|localappdata|userprofile|home|temp|tmp|programfiles|programdata)$/i.test(key)));
    const out = spawnSync(process.execPath, [omegaEntry, ...argv], { cwd: request.workspace, env,
      encoding: 'utf8', timeout: request.timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, windowsHide: true });
    const err = out.error as NodeJS.ErrnoException | undefined;
    if (err) return receipt(err.code === 'ETIMEDOUT' ? 'timeout' : err.code === 'ENOENT' ? 'missing' : 'failed');
    try {
      const run = JSON.parse(out.stdout);
      const result = run.result;
      const worker = result?.stdout ? JSON.parse(result.stdout) : null;
      const exit = Number.isInteger(result?.exitCode) ? result.exitCode : null;
      if (result?.timedOut || exit === 143) return receipt('timeout', exit, out.status);
      if (out.status === 0 && run.status === 'succeeded' && exit === 0 && result.timedOut === false && result.cancelled === false &&
          JSON.stringify(result.args) === JSON.stringify(child) && worker?.exit_code === 0 && worker.exit_classification === 'success' &&
          worker.permissions?.mode === 'fail-on-ask' && worker.approval_bypass === false && worker.sandbox_degraded === false &&
          worker.effective_restrictions?.no_subagents === true && worker.provider === 'openai_codex') return receipt('ok', exit, out.status);
      const reason = `${worker?.exit_classification ?? ''} ${worker?.error ?? ''} ${result?.stderr ?? ''}`;
      const category = /enoent|not found.*tirion/i.test(reason) ? 'missing' : /401|oauth|credential|authentication/i.test(reason) ? 'auth' :
        /permission|sandbox|approval/i.test(reason) ? 'permission' : /provider|connection_lost/i.test(reason) ? 'provider' : 'failed';
      return receipt(category, exit, out.status);
    } catch { return receipt('failed', null, out.status); }
  } };
}
