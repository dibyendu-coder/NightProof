import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function sources(root, extensions) {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const path = `${root}/${entry.name}`;
    if (entry.isDirectory()) return sources(path, extensions);
    if (entry.isFile() && extensions.test(entry.name)) return [path];
    return [];
  });
}

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

const expected = new Set([...sources('src', /\.ts$/), ...sources('scripts', /\.(?:cjs|mjs|js)$/)]);
const records = new Map();
let current;
for (const line of readFileSync(join('coverage', 'lcov.info'), 'utf8').split(/\r?\n/)) {
  if (line.startsWith('SF:')) {
    requireThat(current === undefined, 'Nested LCOV source record');
    const path = line.slice(3).replaceAll('\\', '/');
    requireThat(expected.has(path), 'LCOV contains a non-portable or out-of-scope source path');
    requireThat(!records.has(path), 'Duplicate LCOV source record');
    current = { path, lines: 0, hits: 0 };
  } else if (line.startsWith('DA:')) {
    requireThat(current !== undefined, 'LCOV line data outside a source record');
    const match = /^DA:([1-9]\d*),(\d+)(?:,[^,]+)?$/.exec(line);
    requireThat(match, 'Malformed LCOV line data');
    current.lines++;
    if (Number(match[2]) > 0) current.hits++;
  } else if (line === 'end_of_record') {
    requireThat(current !== undefined, 'LCOV record is missing its source');
    records.set(current.path, current);
    current = undefined;
  }
}
requireThat(current === undefined, 'Unterminated LCOV record');
const missing = [...expected].filter(path => !records.has(path));
requireThat(missing.length === 0, `Missing source records: ${missing.join(', ')}`);
for (const entrypoint of ['src/cli.ts', 'src/watch.ts']) {
  requireThat(records.get(entrypoint)?.hits > 0, `No recorded subprocess execution for ${entrypoint}`);
}
console.log(`LCOV maps to all ${records.size} expected sources; both CLI subprocesses recorded execution.`);
