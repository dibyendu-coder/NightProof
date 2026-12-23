'use strict';

// This fixture emits receipts only. It never launches any executable or model.
const assert = require('node:assert/strict');
const argv = process.argv.slice(2);
const option = name => argv[argv.indexOf(name) + 1];
const firstArg = argv.indexOf('--arg');
assert.ok(firstArg > 0);
const args = argv.slice(firstArg).filter((_, index) => index % 2 === 1);
const childOption = name => args[args.indexOf(name) + 1];
assert.deepEqual(argv.slice(0, 4), ['subagent', 'run', '--command', 'tirion']);
assert.equal(childOption('--shell-sandbox'), 'required');
assert.equal(childOption('--prompt-permission-mode'), 'fail-on-ask');
assert.equal(childOption('--access'), 'manual');
assert.equal(childOption('--allow-tool'), 'apply_patch');
assert.equal(childOption('--max-model-requests'), '3');
assert.equal(childOption('--timeout'), '45');
assert.ok(args.includes('--no-subagents'));
assert.equal(process.env.NIGHTPROOF_TEST_SECRET, undefined);
const task = option('--task');
const result = {
  args: task.endsWith('argv mismatch') ? [...args, 'unexpected'] : args,
  exitCode: 0,
  timedOut: task.endsWith('timeout receipt'),
  cancelled: task.endsWith('cancelled receipt'),
  stdout: JSON.stringify({
    exit_code: 0, exit_classification: 'success', permissions: { mode: 'fail-on-ask' },
    approval_bypass: false, sandbox_degraded: task.endsWith('degraded sandbox'),
    effective_restrictions: { no_subagents: true }, provider: 'openai_codex',
  }),
};
if (task.endsWith('auth failure')) {
  result.exitCode = 1;
  result.stdout = JSON.stringify({ exit_classification: 'authentication failed' });
  process.exitCode = 1;
} else if (task.endsWith('malformed receipt')) {
  console.log('not JSON');
  return;
}
console.log(JSON.stringify({ status: 'succeeded', result }));
