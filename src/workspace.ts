import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, copyFileSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { relativeFile } from './config.js';
import type { Config } from './types.js';

export const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
export const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
export function atomic(path: string, data: unknown) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600);
  try { writeFileSync(fd, JSON.stringify(data, null, 2) + '\n'); fsyncSync(fd); }
  finally { closeSync(fd); }
  replaceAtomicFile(tmp, path);
}

export class AtomicRenameError extends Error {
  constructor(cause: unknown) {
    const code = (cause as NodeJS.ErrnoException | undefined)?.code;
    super(`Atomic rename failed (${typeof code === 'string' && /^E[A-Z0-9]+$/.test(code) ? code : 'UNKNOWN'})`, { cause });
  }
}

const renameDelaysMs = [10, 25, 50, 100];
const sleepCell = new Int32Array(new SharedArrayBuffer(4));
export function replaceAtomicFile(temp: string, destination: string, platform = process.platform,
  rename = renameSync, wait = (ms: number) => { Atomics.wait(sleepCell, 0, 0, ms); }) {
  for (const delay of [...renameDelaysMs, undefined]) {
    try { rename(temp, destination); return; }
    catch (error) {
      // Windows reports EPERM when a reader temporarily denies delete sharing.
      if (platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM' || delay === undefined) {
        throw new AtomicRenameError(error);
      }
      wait(delay);
    }
  }
}
const limit = 4 * 1024 * 1024;
function plain(path: string, folder: boolean) {
  const s = lstatSync(path);
  if (s.isSymbolicLink() || (folder ? !s.isDirectory() : !s.isFile() || s.nlink !== 1 || s.size > limit)) throw new Error('Unsafe file or directory in enrolled workspace');
  if (realpathSync(path) !== path) throw new Error('Workspace alias detected');
}
export function checkedFile(root: string, name: string) {
  const parts = relativeFile(name).split('/');
  let path = root;
  plain(path, true);
  for (const [i, part] of parts.entries()) {
    path = join(path, part);
    plain(path, i < parts.length - 1);
  }
  return path;
}
export function snapshot(config: Config): Record<string, string> {
  return Object.fromEntries(config.files.map((f) => [f, sha(readFileSync(checkedFile(config.project, f)))]));
}
export function copyEnrolled(config: Config, dest: string, expected: Record<string, string>) {
  const parent = dirname(dest);
  plain(parent, true);
  mkdirSync(dest, { mode: 0o700 });
  for (const file of config.files) {
    const to = join(dest, file);
    mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
    copyFileSync(checkedFile(config.project, file), to, constants.COPYFILE_EXCL);
  }
  if (!equal(inventory(dest), expected)) throw new Error('Enrolled inputs changed during copy');
}
export function inventory(root: string) {
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  let entries = 0;
  function walk(dir: string) {
    plain(dir, true);
    const names = readdirSync(dir, { withFileTypes: true });
    if (dir !== root && !names.length) result[relative(root, dir).split(sep).join('/') + '/'] = 'empty-directory';
    for (const item of names) {
      if (++entries > 512) throw new Error('Workspace inventory limit exceeded');
      const path = join(dir, item.name);
      const name = relative(root, path).split(sep).join('/');
      relativeFile(name);
      if (item.isDirectory()) walk(path);
      else { plain(path, false); result[name] = sha(readFileSync(path)); }
    }
  }
  walk(root);
  return result;
}
export function equal(a: Record<string, string>, b: Record<string, string>) {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((f) => Object.hasOwn(b, f) && a[f] === b[f]);
}
export function under(root: string, path: string) {
  const r = relative(resolve(root), resolve(path));
  return !r || (r !== '..' && !r.startsWith(`..${sep}`) && resolve(root, r) === resolve(path));
}
