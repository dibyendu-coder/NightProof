'use strict';

const assert = require('node:assert/strict');
const { add } = require('./add.cjs');

// Only the crash-recovery test uses this window. The six-hour watch does not enroll this fixture.
setTimeout(() => assert.equal(add(4, 5), 9), 2500);
