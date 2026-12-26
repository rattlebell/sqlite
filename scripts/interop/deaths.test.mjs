import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findPossibleMoves } from './deaths.mjs';

describe('findPossibleMoves', () =>
{
  const commands = ['open', 'begin', 'commit', 'checkpoint', 'begin', 'commit', 'end'];
  const moves = { before: 0, first: 1, second: 2 };
  const findBehind = (answerCount) => findPossibleMoves(commands, answerCount, moves);

  it('has each commit that was answered, and lets the next one be there or not', () =>
  {
    assert.deepEqual([0, 2].map(findBehind), [[0, 1], [0, 1]]);
    assert.deepEqual([3, 5].map(findBehind), [[1, 2], [1, 2]]);
    assert.deepEqual([6, 7].map(findBehind), [[2], [2]]);
  });
});
