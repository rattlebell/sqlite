import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { comparePassedCounts, formatPassedCounts, parsePassedCounts, renewPassedCounts } from './passed-counts.mjs';

const passedCounts = new Map([['b.test', 3], ['a.test', 12], ['long.test', 7]]);

describe('parsePassedCounts', () =>
{
  it('reads what formatPassedCounts writes, which sorts by the name', () =>
  {
    const written = formatPassedCounts(passedCounts);

    assert.equal(written, 'a.test 12\nb.test 3\nlong.test 7\n');
    assert.deepEqual(parsePassedCounts(written), passedCounts);
    assert.equal(formatPassedCounts(parsePassedCounts('')), '');
  });

  it('refuses a line without a file, a number, or a record that passes', () =>
  {
    for (const line of ['a.test', '12', 'a.test x', 'a.test 0', '<<<<<<< a.test 1'])
    {
      assert.throws(() => parsePassedCounts(`${line}\n`), /has a line without a file and a number/u);
    }
  });
});

describe('comparePassedCounts', () =>
{
  it('finds the files that pass fewer or more records or have no number, and leaves out one that did not run', () =>
  {
    const outcomes = [
      { name: 'a.test', passed: 11 }, { name: 'b.test', passed: 4 }, { name: 'c.test', passed: 1 },
      { name: 'd.test', passed: 0 },
    ];

    assert.deepEqual(comparePassedCounts(passedCounts, outcomes), {
      fallen: [{ name: 'a.test', passed: 11, expected: 12 }],
      risen: ['b.test'],
      missing: new Map([['c.test', 1]]),
    });
    assert.deepEqual(
      comparePassedCounts(passedCounts, [{ name: 'b.test', passed: 3 }]),
      { fallen: [], risen: [], missing: new Map() },
    );
  });

  it('takes a listed file of which nothing passes for one that passes fewer', () =>
  {
    assert.deepEqual(
      comparePassedCounts(passedCounts, [{ name: 'long.test', passed: 0 }]).fallen,
      [{ name: 'long.test', passed: 0, expected: 7 }],
    );
  });
});

describe('renewPassedCounts', () =>
{
  it('takes the numbers of the files that ran, and drops one of which nothing passes', () =>
  {
    const outcomes = [{ name: 'a.test', passed: 13 }, { name: 'b.test', passed: 0 }, { name: 'c.test', passed: 1 }];

    assert.equal(formatPassedCounts(renewPassedCounts(passedCounts, outcomes)), 'a.test 13\nc.test 1\nlong.test 7\n');
  });
});
