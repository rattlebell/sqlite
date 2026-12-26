import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createKillTrigger, judgeLines } from './bank.mjs';

const buildSnapshot = (label, firstAmounts) =>
{
  return `${label}|${[...firstAmounts, ...Array.from({ length: 24 - firstAmounts.length }, () => 1000)].join(',')}`;
};

const start = { counts: { least: 5, most: 6 }, isKilled: false };

describe('judgeLines', () =>
{
  it('takes what a program writes that came to its end, and knows its count then', () =>
  {
    const lines = [
      'count|6',
      buildSnapshot('first', []),
      buildSnapshot('again', []),
      'commit',
      'count|7',
      buildSnapshot('first', [900, 1100]),
      'checkpoint',
      '0|12|-1',
      'Error near line 7: database is locked (5)',
      'refused|the database is locked',
      'count|7',
      'end',
    ];

    assert.deepEqual(judgeLines(lines, start), { faults: [], counts: { least: 7, most: 7 } });
  });

  it('finds a snapshot that mixes two commits, or that changes in its transaction', () =>
  {
    const mixed = buildSnapshot('first', [900]);
    const [before, behind] = [buildSnapshot('first', []), buildSnapshot('again', [900, 1100])];

    assert.deepEqual(judgeLines([mixed, 'end'], start).faults, [`${mixed}, which adds up to 23900 and not to 24000`]);
    assert.deepEqual(judgeLines(['first|24000', 'end'], start).faults.length, 1);
    assert.deepEqual(judgeLines([before, behind, 'end'], start).faults, [
      `${behind}, where the same transaction read ${before.slice('first|'.length)}`,
    ]);
  });

  it('finds a commit that is lost, or that counts twice', () =>
  {
    const judgeCounts = (counts) => judgeLines([...counts.map((count) => `count|${count}`), 'end'], start).faults;

    assert.deepEqual(judgeCounts([4]), ['count|4, where the count is from 5 to 6']);
    assert.deepEqual(judgeCounts([6, 5]), ['count|5, where the count is from 6 to 7']);
    assert.deepEqual(judgeCounts([6, 8]), ['count|8, where the count is from 6 to 7']);
  });

  it('lets a killed program have committed once more than it said, and any other one come to its end', () =>
  {
    const lines = ['count|6', 'commit'];

    assert.deepEqual(judgeLines(lines, { ...start, isKilled: true }), { faults: [], counts: { least: 6, most: 7 } });
    assert.deepEqual(judgeLines([], { ...start, isKilled: true }), { faults: [], counts: start.counts });
    assert.deepEqual(judgeLines(lines, start).faults, ['no end behind ["count|6","commit"]']);
  });

  it('takes no line that it does not know', () =>
  {
    const line = 'Error near line 3: database disk image is malformed (11)';

    assert.deepEqual(judgeLines([line, 'end'], start).faults, [line]);
  });
});

describe('createKillTrigger', () =>
{
  const lines = ['commit', 'count|1', 'commit', 'commit', 'end'];
  const findTriggers = (plan) => lines.map(createKillTrigger(plan)).flatMap((isTriggered, i) => isTriggered ? [i] : []);

  it('tells of the line that has the marker for the time of the count, and of no other one', () =>
  {
    assert.deepEqual(findTriggers({ marker: 'commit', count: 2 }), [2]);
    assert.deepEqual(findTriggers({ marker: 'commit', count: 4 }), []);
  });

  it('takes the one end that there is, whatever the count is', () =>
  {
    assert.deepEqual(findTriggers({ marker: 'end', count: 3 }), [4]);
  });
});
