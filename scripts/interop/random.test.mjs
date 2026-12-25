import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSeries, createRandom, isPicked, maybe, repeatByWeight } from './random.mjs';

// Gives the numbers of a list one after the other.
const createFixedRandom = (numbers) =>
{
  const left = [...numbers];

  return { pickBelow: (limit) => left.shift() % limit };
};

describe('isPicked', () =>
{
  it('is true for the first of the numbers below its limit alone', () =>
  {
    const random = createFixedRandom([0, 1, 2, 3]);

    assert.deepEqual(Array.from({ length: 4 }, () => isPicked(random, 3)), [true, false, false, true]);
  });
});

describe('maybe', () =>
{
  it('gives the text where it is picked, and draws the numbers of the text there alone', () =>
  {
    const random = createFixedRandom([0, 7, 1, 0, 8]);
    const texts = Array.from({ length: 3 }, () => maybe(random, 4, () => ` LIMIT ${random.pickBelow(10)}`));

    assert.deepEqual(texts, [' LIMIT 7', '', ' LIMIT 8']);
  });
});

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
