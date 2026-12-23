export type Source = 'test' | 'typecheck' | 'lint' | 'build' | 'sonar';
export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type Eligibility = 'eligible' | 'approval-required' | 'blocked';
export type WorkerKind = 'simulated' | 'tirion';

export interface Command {
  id: string;
  kind: Exclude<Source, 'sonar'>;
  args: string[]; // Current Node executable only. No shell.
  timeoutMs: number;
  file?: string; // User-configured attribution for nonzero checks.
  failureExit?: number; // Only this exit code is treated as a reproduced defect.
}

export interface RepairRule {
  check: string;
  file: string;
  instruction: string;
  expectedSha256: string;
  dependsOn: string[];
  risk: 'low' | 'high';
  complexity: 'small' | 'large';
}

export interface Config {
  project: string;
  files: string[];
  checks: Command[];
  regressions: string[];
  repairs: RepairRule[];
  timeBudgetMs: number;
  sonar?: { importFile: string; origin: 'synthetic' | 'exported' };
}

export interface FutureSonarRetrieval {
  baseUrl: string;
  organization: string;
  projectKey: string;
  tokenEnv: string; // Name only; never resolved by the offline adapter.
}

export interface CheckResult {
  id: string;
  status: 'pass' | 'fail' | 'timeout' | 'unavailable';
  exitCode: number | null;
  durationMs: number;
}

export interface Finding {
  id: string;
  source: Source;
  severity: Severity;
  file: string | null;
  description: string;
  evidence: string;
  verification: string | null;
  confidence: 'high' | 'low';
  eligibility: Eligibility;
}

export interface Task {
  issue: Finding;
  target: string | null;
  checks: string[];
  dependencies: string[];
  maxAttempts: 1;
  timeoutMs: number;
  stopConditions: string[];
  approval: string;
  score: number;
  reason: string;
}

export interface Scan { checks: CheckResult[]; findings: Finding[] }
export interface ScanAdapter { scan(config: Config, checkResults: CheckResult[]): Finding[] }
export interface Receipt {
  worker: WorkerKind;
  status: 'ok' | 'timeout' | 'missing' | 'auth' | 'permission' | 'provider' | 'failed';
  durationMs: number;
  exitCode: number | null;
  omegaExit?: number | null;
}
export interface RepairRequest { workspace: string; target: string; instruction: string; timeoutMs: number; output: string }
export interface RepairWorker { kind: WorkerKind; repair(request: RepairRequest): Receipt }
export interface Verifier { check(command: Command, cwd: string, budgetMs: number): CheckResult }
export interface Outcome {
  id: string;
  status: 'in-flight' | 'accepted' | 'rejected' | 'blocked';
  attempts: number;
  reason: string;
  receipt?: Receipt;
  before?: CheckResult[];
  after?: CheckResult[];
  beforeHash?: string;
  afterHash?: string;
}
export interface RunState {
  id: string;
  stage: string;
  worker: WorkerKind;
  startedAt: number;
  configHash: string;
  budgetMs: number;
  spentMs: number;
  scan?: Scan;
  tasks?: Task[];
  outcomes: Record<string, Outcome>;
  checkpoints: { phase: string; superstep: number; next: string[] }[];
  finishedAt?: number;
}
