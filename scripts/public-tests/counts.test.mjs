import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sumCounts } from './counts.mjs';

describe('sumCounts', () =>
{
  it('adds up the counts of a name, and leaves out one that comes to nothing', () =>
  {
    assert.deepEqual(Array.from(sumCounts([['b', 1], ['a', 2], ['c', 0], ['b', 3]])), [['b', 4], ['a', 2]]);
  });
});
