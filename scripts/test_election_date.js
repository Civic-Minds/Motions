import assert from 'node:assert/strict';
import { isElectionActive } from '../src/utils/electionDate.js';

const date = '2030-10-28';
assert.equal(isElectionActive(date, new Date(2030, 9, 27, 12)), true, 'day before');
assert.equal(isElectionActive(date, new Date(2030, 9, 28, 0, 0)), true, 'election day, midnight');
assert.equal(isElectionActive(date, new Date(2030, 9, 28, 23, 59)), true, 'election day, late');
assert.equal(isElectionActive(date, new Date(2030, 9, 29, 0, 0)), false, 'day after');
assert.equal(isElectionActive(undefined), false, 'no date');
assert.equal(isElectionActive(null), false, 'null date');
assert.equal(isElectionActive(''), false, 'empty date');

console.log('Election date checks passed.');
