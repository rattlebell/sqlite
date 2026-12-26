import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createDatabase, formatCommand, parseAnswer, runWithSqlite } from './sides.mjs';

describe('formatCommand', () =>
{
  it('writes the texts in hex and the values as words', () =>
  {
    const work = { way: 'text', texts: ['A', 'B'], rows: [[1, 'x'], []] };

    assert.equal(formatCommand('/a.db', work), 'text /a.db 41,42 i:1,t:78;-');
  });
});

describe('parseAnswer', () =>
{
  it('reads the time in milliseconds and what was done', () =>
  {
    assert.deepEqual(parseAnswer('ok 2500000 3 4'), { milliseconds: 2.5, rowCount: 3, changeCount: 4 });
  });

  it('refuses the answer of a failure', () =>
  {
    assert.throws(() => parseAnswer('error no such table: a'), /no such table: a/u);
  });
});

describe('runWithSqlite', () =>
{
  let folder = null;

  before(async () =>
  {
    folder = await mkdtemp(join(tmpdir(), 'sqlite-benchmark-test-'));
  });

  after(async () =>
  {
    await rm(folder, { recursive: true, force: true });
  });

  const runWork = (name, work) =>
  {
    const path = join(folder, name);
    createDatabase(path, [
      { sql: 'CREATE TABLE a (b)', rows: [[]] },
      { sql: 'INSERT INTO a VALUES (?)', rows: [[1], [2], [3]] },
    ]);
    const { rowCount, changeCount } = runWithSqlite(path, work);

    return { rowCount: rowCount, changeCount: changeCount };
  };

  it('runs every text with every row of values, whichever way', () =>
  {
    const texts = ['SELECT b FROM a WHERE b >= ?', 'SELECT b FROM a WHERE b < ?'];

    for (const way of ['prepared', 'transaction', 'text', 'opening'])
    {
      const work = { way: way, texts: texts, rows: [[1], [3]] };
      assert.deepEqual(runWork(`${way}.db`, work), { rowCount: 6, changeCount: 0 }, way);
    }
  });

  it('counts the rows that were changed', () =>
  {
    const work = { way: 'transaction', texts: ['DELETE FROM a WHERE b = ?'], rows: [[1], [3], [5]] };

    assert.deepEqual(runWork('changes.db', work), { rowCount: 0, changeCount: 2 });
  });
});
