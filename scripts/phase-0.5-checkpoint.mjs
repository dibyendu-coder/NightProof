import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = resolve(dirname(script), '..');
const base = join(root, '.smoke-test');
const names = ['seed', 'double', 'finish'];
const values = [2, 4, 5];
const stopped = 75;
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rows = (file) => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const append = (file, row) => appendFileSync(file, JSON.stringify(row) + '\n');

async function run(mode, core, dir) {
  const { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
    defineWorkflow, inputStep, outputStep, tool, toolStep } = await import(pathToFileURL(core).href);
  const checkpointFile = join(dir, 'checkpoint.json');
  const saved = mode === 'resume' ? json(checkpointFile) : undefined;
  if (mode === 'start') assert.equal(existsSync(checkpointFile), false);
  if (saved) {
    assert.ok(saved.checkpoint.completedNodeIds.includes('seed'));
    assert.deepEqual(saved.checkpoint.nextNodeIds, ['double']);
  }
  const tools = new ToolRegistry();
  for (const [i, name] of names.entries()) {
    tools.register(tool({
      name,
      description: `Deterministic ${name} operation`,
      inputSchema: { value: 'number' },
      execute: ({ value }) => {
        const result = i === 0 ? value : i === 1 ? 2 * value : value + 1;
        append(join(dir, 'effects.jsonl'), { name, value: result, pid: process.pid });
        return { value: result };
      },
    }));
  }
  const workflow = defineWorkflow({
    id: 'nightproof-checkpoint-demo', name: 'NightProof checkpoint demo',
    steps: [inputStep(), ...names.map((name, i) => toolStep(name, name, {
      arguments: { value: i === 0 ? '{{input.value}}' : `{{nodes.${names[i - 1]}.content.value}}` },
    })), outputStep('result', { inputFrom: 'nodes.finish.content' })],
  }).workflow;
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry() });
  const runner = new AgentWorkflowRunner({ runtime, agents: [], onEvent(event) {
    if (event.kind !== 'workflow.checkpointed') return;
    const { checkpoint, workflowRunId } = event;
    writeFileSync(checkpointFile + '.tmp', JSON.stringify({ workflowRunId, checkpoint }));
    renameSync(checkpointFile + '.tmp', checkpointFile);
    append(join(dir, 'checkpoints.jsonl'), {
      pid: process.pid, phase: checkpoint.phase, superstep: checkpoint.superstep,
      completed: checkpoint.completedNodeIds, next: checkpoint.nextNodeIds,
    });
    // Exit only after Omega's checkpoint and the audit row have been saved.
    if (mode === 'start' && checkpoint.completedNodeIds.includes('seed') && checkpoint.nextNodeIds.includes('double')) {
      process.stdout.write(`Interrupted after seed checkpoint; pid=${process.pid}\n`, () => process.exit(stopped));
      return new Promise(() => {});
    }
  } });
  const result = saved
    ? await runner.resume(workflow, { input: saved.checkpoint.state.input }, { checkpoint: saved.checkpoint })
    : await runner.run(workflow, { input: { value: 2 } });
  assert.equal(mode, 'resume', 'initial process should have exited at the first task checkpoint');
  writeFileSync(join(dir, 'result.json'), JSON.stringify({ pid: process.pid, status: result.status, output: result.output }));
}

function verify(dir) {
  const effects = rows(join(dir, 'effects.jsonl'));
  const checkpoints = rows(join(dir, 'checkpoints.jsonl'));
  const result = json(join(dir, 'result.json'));
  assert.deepEqual(effects.map(({ name, value }) => [name, value]), names.map((name, i) => [name, values[i]]));
  const [first, second, third] = effects;
  assert.notEqual(first.pid, second.pid);
  assert.equal(third.pid, second.pid);
  assert.equal(result.pid, second.pid);
  assert.equal(result.status, 'succeeded');
  assert.deepEqual(result.output, { value: 5 });
  for (let i = 0; i < names.length; i++) {
    const next = names[i + 1];
    assert.ok(checkpoints.some((row) => row.pid === effects[i].pid && row.completed.includes(names[i]) &&
      (next ? row.next.includes(next) : !row.next.some((id) => names.includes(id)))));
  }
  const final = json(join(dir, 'checkpoint.json')).checkpoint;
  assert.ok(names.every((name) => final.completedNodeIds.includes(name)));
  assert.deepEqual(final.nextNodeIds, []);
  return { effects, checkpoints, result };
}

function launch(mode, core, dir, expected) {
  const child = spawnSync(process.execPath, [script, mode, core, dir], { cwd: dir, encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (child.error) throw child.error;
  if (child.stdout) process.stdout.write(child.stdout);
  if (child.stderr) process.stderr.write(child.stderr);
  assert.equal(child.status, expected, `${mode} exit (${child.signal ?? 'no signal'})`);
  return child.status;
}

const [mode, arg, dir] = process.argv.slice(2);
if (mode === 'demo' && arg) {
  const core = resolve(arg);
  const work = mkdtempSync(join(base, 'checkpoint-'));
  console.log(`Disposable workspace: ${work}`);
  const startExit = launch('start', core, work, stopped);
  const before = rows(join(work, 'effects.jsonl'));
  assert.deepEqual(before.map(({ name, value }) => [name, value]), [['seed', 2]]);
  const saved = json(join(work, 'checkpoint.json')).checkpoint;
  assert.deepEqual(saved.nextNodeIds, ['double']);
  assert.equal(existsSync(join(work, 'result.json')), false);
  const resumeExit = launch('resume', core, work, 0);
  console.log(JSON.stringify({ at: new Date().toISOString(), work, startExit, resumeExit, before, ...verify(work) }, null, 2));
} else if (mode === 'verify' && arg) {
  console.log(JSON.stringify(verify(resolve(arg)), null, 2));
} else if ((mode === 'start' || mode === 'resume') && arg && dir) {
  await run(mode, arg, dir);
} else {
  throw new Error('Usage: node scripts/phase-0.5-checkpoint.mjs demo <installed hub-core.mjs> | verify <disposable dir>');
}
