import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createStatementTrail, findDifferencesBehind } from './shown-statements.mjs';

const longStatement = `SELECT ${'1'.repeat(300)}`;

describe('findDifferencesBehind', () =>
{
  it('puts the start of its statement before each difference', async () =>
  {
    const found = { 'SELECT 1': [], 'SELECT 2': ['one', 'other'], [longStatement]: ['last'] };

    assert.deepEqual(await findDifferencesBehind(Object.keys(found), async (statement) => found[statement]), [
      'behind SELECT 2\none',
      'behind SELECT 2\nother',
      `behind ${longStatement.slice(0, 200)}\nlast`,
    ]);
  });
});

describe('createStatementTrail', () =>
{
  it('makes one text of the differences below every statement before them', () =>
  {
    const noteStatement = createStatementTrail('foreign keys on');

    assert.deepEqual(noteStatement('BEGIN', []), []);
    assert.deepEqual(noteStatement(longStatement, ['one', 'other']), [
      `foreign keys on\nBEGIN;\n${longStatement.slice(0, 200)}\none\nother`,
    ]);
  });

  it('begins with the first statement where no line comes before', () =>
  {
    assert.deepEqual(createStatementTrail()('COMMIT', ['one']), ['COMMIT\none']);
  });
});
