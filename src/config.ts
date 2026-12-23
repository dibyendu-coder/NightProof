import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Command, Config, RepairRule } from './types.js';

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected configuration object');
  return value as Record<string, unknown>;
}
function string(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw new Error('Expected nonempty bounded string');
  return value;
}
function array(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 256) throw new Error('Expected bounded array');
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error('Integer outside permitted range');
  return value;
}
function choice<const T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new Error('Unsupported configuration value');
  return value as T;
}
export function id(value: unknown): string {
  const s = string(value);
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(s) || ['constructor', 'prototype', 'tostring', 'valueof'].includes(s)) throw new Error('Invalid identifier');
  return s;
}
export function relativeFile(value: unknown): string {
  const s = string(value);
  if (!s.split('/').every((part) => /^[\w-][\w.-]*$/.test(part) && !part.endsWith('.') &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)) ||
    /(?:(?:^|\/)(?:node_modules|credentials|secrets|auth\.json|oauth\.json|tokens\.json|connect\.json)(?:\/|$)|\.(?:key|pem|p12|pfx|encrypted)$)/i.test(s)) throw new Error('Unsafe or private relative path');
  return s;
}
export function hash(value: unknown): string {
  const s = string(value);
  if (!/^[0-9a-f]{64}$/i.test(s)) throw new Error('Expected SHA-256 in hex');
  return s.toLowerCase();
}
function unique(values: string[]) {
  if (new Set(values.map((s) => s.toLowerCase())).size !== values.length) throw new Error('Duplicate identifier or path');
  return values;
}
export function loadConfig(path: string): Config {
  const configFile = resolve(path);
  const raw = object(JSON.parse(readFileSync(configFile, 'utf8')));
  const project = resolve(dirname(configFile), string(raw.project));
  if (realpathSync(project) !== project || !statSync(project).isDirectory()) throw new Error('Project must be a canonical directory, not an alias');
  const files = unique(array(raw.files).map(relativeFile));
  if (!files.length) throw new Error('Enroll at least one project file');
  const enrolled = (value: unknown) => {
    const file = relativeFile(value);
    if (!files.includes(file)) throw new Error('Referenced file is not enrolled');
    return file;
  };
  const checks: Command[] = array(raw.checks).map((item) => {
    const c = object(item);
    const [entry, ...args] = array(c.args).map(string);
    if (!entry || !/\.(?:cjs|mjs|js)$/.test(entry)) throw new Error('A check must name an enrolled JavaScript entry point');
    return { id: id(c.id), kind: choice(c.kind, ['test', 'typecheck', 'lint', 'build']), args: [enrolled(entry), ...args],
      timeoutMs: integer(c.timeoutMs, 50, 30000), file: c.file === undefined ? undefined : enrolled(c.file),
      failureExit: c.failureExit === undefined ? 1 : integer(c.failureExit, 1, 125) };
  });
  const checkIds = unique(checks.map((c) => c.id));
  const checkId = (value: unknown) => {
    const key = id(value);
    if (!checkIds.includes(key)) throw new Error('Unknown check identifier');
    return key;
  };
  const repairs: RepairRule[] = array(raw.repairs).map((item) => {
    const r = object(item);
    const check = checkId(r.check);
    const file = enrolled(r.file);
    if (checks.find((c) => c.id === check)?.file !== file || checks.some((c) => c.args[0] === file)) throw new Error('Repair target must match check attribution and cannot be a check entry point');
    return { check, file, instruction: string(r.instruction), expectedSha256: hash(r.expectedSha256),
      dependsOn: unique(array(r.dependsOn).map(checkId)), risk: choice(r.risk, ['low', 'high']), complexity: choice(r.complexity, ['small', 'large']) };
  });
  unique(repairs.map((r) => r.check));
  const sonar = raw.sonar === undefined ? undefined : object(raw.sonar);
  return { project, files, checks, repairs, regressions: unique(array(raw.regressions).map(checkId)),
    timeBudgetMs: integer(raw.timeBudgetMs, 100, 600000), sonar: sonar && {
      importFile: resolve(dirname(configFile), relativeFile(sonar.importFile)), origin: choice(sonar.origin, ['synthetic', 'exported']) } };
}
