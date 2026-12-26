import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hasFunctionCall, hasNamedParameter, isChangingSql } from './sql-text.mjs';

describe('hasNamedParameter', () =>
{
  it('finds one outside of quotes and comments alone', () =>
  {
    assert.equal(hasNamedParameter('SELECT $a'), true);
    assert.equal(hasNamedParameter('SELECT :a, 1'), true);
    assert.equal(hasNamedParameter("SELECT '$.a', \"@b\", [:c] -- $d"), false);
    assert.equal(hasNamedParameter('SELECT ?1'), false);
  });
});

describe('hasFunctionCall', () =>
{
  it('finds a call by its whole name', () =>
  {
    assert.equal(hasFunctionCall('SELECT Randstr (1, 2)', ['randstr']), true);
    assert.equal(hasFunctionCall("SELECT my_randstr(1), 'randstr('", ['randstr']), false);
  });
});

describe('isChangingSql', () =>
{
  const reading = [
    'SELECT replace(a, 1, 2) FROM t', 'VALUES (1); SELECT 2;', "SELECT 'x; DROP TABLE t'", '-- DELETE\n', '',
    'WITH c AS (SELECT 1) SELECT * FROM c', 'PRAGMA integrity_check', 'PRAGMA main.table_info(t)', 'PRAGMA encoding',
    'PRAGMA cache_size = 10', 'EXPLAIN DELETE FROM t',
  ];

  for (const sql of reading)
  {
    it(`takes "${sql}" for one that reads`, () =>
    {
      assert.equal(isChangingSql(sql), false);
    });
  }

  const changing = [
    'SELECT 1; INSERT INTO t VALUES (1)', 'WITH c AS (SELECT 1) DELETE FROM t', 'BEGIN', 'PRAGMA foreign_keys = 1',
    'PRAGMA wal_checkpoint', '/* why */ CREATE TABLE t(a)',
  ];

  for (const sql of changing)
  {
    it(`takes "${sql}" for one that changes`, () =>
    {
      assert.equal(isChangingSql(sql), true);
    });
  }
});
