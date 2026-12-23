const { add } = require('./add.cjs');
const cases = [[2, 3, 5], [-2, 3, 1], [0, 0, 0]];
if (!cases.every(([a, b, expected]) => add(a, b) === expected)) process.exitCode = 1;
