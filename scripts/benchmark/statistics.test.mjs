import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { computeMedian, computeSpread, hasEnoughRuns } from './statistics.mjs';

const steady = Array.from({ length: 5 }, () => 10);

describe('computeMedian', () =>
{
  it('takes the middle by size, or the mean of the two there', () =>
  {
    assert.equal(computeMedian([9, 100, 10]), 10);
    assert.equal(computeMedian([10, 4, 100, 8]), 9);
  });
});

describe('computeSpread', () =>
{
  it('is the width of the middle half as a part of the median, whatever lies outside', () =>
  {
    assert.equal(computeSpread([1, 9, 10, 11, 1000]), 0.2);
    assert.equal(computeSpread(steady), 0);
  });
});

describe('hasEnoughRuns', () =>
{
  it('takes 5 runs at least', () =>
  {
    assert.equal(hasEnoughRuns([[], []]), false);
    assert.equal(hasEnoughRuns([steady.slice(1), steady.slice(1)]), false);
    assert.equal(hasEnoughRuns([steady, steady]), true);
  });

  it('goes on while the last runs move the median of one side', () =>
  {
    assert.equal(hasEnoughRuns([steady, [10, 10, 12, 14, 15]]), false);
  });

  it('ends after 15 runs in any case', () =>
  {
    const growing = Array.from({ length: 15 }, (_, i) => 2 ** i);
    assert.equal(hasEnoughRuns([growing.slice(1), growing.slice(1)]), false);
    assert.equal(hasEnoughRuns([growing, growing]), true);
  });
});
