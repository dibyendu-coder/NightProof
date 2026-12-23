import { pathToFileURL } from 'node:url';

interface Checkpoint {
  phase: string;
  superstep: number;
  nextNodeIds: string[];
  completedNodeIds: string[];
  state: { input: { run: string } };
}
interface Event { kind: string; checkpoint: Checkpoint }
export type Step = { name: string; execute: () => { ok: number } };

// The installed 1.7.0 bundle exposes these same APIs used by Phase 0.5.
// The runtime imports the user's installed bundle, not a separately downloaded SDK.
export async function coordinate(core: string, run: string, steps: Step[], save: (value: Checkpoint) => void, checkpoint?: Checkpoint) {
  const { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
    defineWorkflow, inputStep, outputStep, tool, toolStep } = await import(pathToFileURL(core).href);
  const tools = new ToolRegistry();
  for (const step of steps) tools.register(tool({ name: step.name, description: `NightProof ${step.name}`, inputSchema: { ready: 'number' }, execute: step.execute }));
  const workflow = defineWorkflow({ id: 'nightproof-maintenance-v1', name: 'NightProof maintenance', steps: [inputStep(),
    ...steps.map((step, index) => toolStep(step.name, step.name, {
      arguments: { ready: index ? `{{nodes.${steps[index - 1]!.name}.content.ok}}` : 1 },
    })), outputStep('result', { inputFrom: `nodes.${steps.at(-1)!.name}.content` })] }).workflow;
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry() });
  const runner = new AgentWorkflowRunner({ runtime, agents: [], onEvent(event: Event) {
    if (event.kind === 'workflow.checkpointed') save(event.checkpoint);
  } });
  const result = checkpoint ? await runner.resume(workflow, { input: checkpoint.state.input }, { checkpoint }) : await runner.run(workflow, { input: { run } });
  if (result.status !== 'succeeded') throw new Error('Omega workflow did not complete');
}
export type { Checkpoint };
