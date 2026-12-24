import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSeries, createRandom, repeatByWeight } from './random.mjs';

describe('repeatByWeight', () =>
{
  it('gives each value as often as its weight says, in the order of the entries', () =>
  {
    assert.deepEqual(repeatByWeight([[2, 'a'], [1, 'b'], [0, 'c'], [3, 'd']]), ['a', 'a', 'b', 'd', 'd', 'd']);
  });
});

describe('buildSeries', () =>
{
  it('builds each value of the numbers behind those of the one before', () =>
  {
    const random = createRandom(5);
    const numbers = Array.from({ length: 6 }, () => random.pickBelow(1000));

    assert.deepEqual(
      buildSeries(5, 3, (source) => [source.pickBelow(1000), source.pickBelow(1000)]),
      [numbers.slice(0, 2), numbers.slice(2, 4), numbers.slice(4)],
    );
  });
});
