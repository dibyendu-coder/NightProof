const assert = require('node:assert/strict');
const path = require('node:path');

const { add } = require(path.resolve(process.argv[2]));
const cases = [[2, 3, 5], [-2, 3, 1], [0, 0, 0]];
for (const [a, b, expected] of cases) {
  const label = `add(${a},${b}) = ${expected}`;
  try {
    assert.equal(add(a, b), expected, label);
    console.log(`PASS ${label}`);
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error;
    console.error(`FAIL ${label}; actual=${error.actual}`);
    process.exitCode = 1;
  }
}
