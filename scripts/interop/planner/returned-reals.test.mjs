import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodeReal } from '../values.mjs';
import { adaptReturnedReals } from './returned-reals.mjs';

const real = encodeReal(5);

test('expects the real of the package where sqlite3 computes the integer of the same value', () =>
{
  assert.deepEqual(adaptReturnedReals(['i:1,i:5', 'i:2,null'], [`i:1,${real}`, 'i:2,null'], [1]), [
    `i:1,${real}`, 'i:2,null',
  ]);
});

test('expects what sqlite3 gives for a column alone', () =>
{
  assert.deepEqual(adaptReturnedReals(['i:5,i:5'], [`${real},${real}`], [1]), [`i:5,${real}`]);
});

test('expects the real of sqlite3 where the package computes an integer', () =>
{
  assert.deepEqual(adaptReturnedReals([real], ['i:5'], [0]), [real]);
});

test('expects the integer of sqlite3 beside another value, a real too large to be stored so, and no row', () =>
{
  const large = 2 ** 47;

  assert.deepEqual(adaptReturnedReals(['i:5'], [encodeReal(6)], [0]), ['i:5']);
  assert.deepEqual(adaptReturnedReals([`i:${large}`], [encodeReal(large)], [0]), [`i:${large}`]);
  assert.deepEqual(adaptReturnedReals(['i:5'], [], [0]), ['i:5']);
});
