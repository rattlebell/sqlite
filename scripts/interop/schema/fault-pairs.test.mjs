import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildFaultyStatements } from './fault-pairs.mjs';

describe('buildFaultyStatements', () =>
{
  const statements = buildFaultyStatements('t');

  it('writes a fault alone, beside one of another clause, and beside another assignment', () =>
  {
    for (const statement of [
      'UPDATE t  SET b = missing_value FROM u WHERE a = 1 RETURNING a, *',
      'UPDATE t  SET a = 2 FROM u, t WHERE a = 1 RETURNING t.*',
      'UPDATE t  SET missing_column = 1, (b, c) = (SELECT 1) WHERE a = 1 RETURNING a, *',
      'UPDATE OR REPLACE t  SET b = missing_value FROM u WHERE a = 1 RETURNING t.*',
      'DELETE FROM t INDEXED BY missing_index WHERE sum(b) = 1 RETURNING a, *',
    ])
    {
      assert.ok(statements.includes(statement), statement);
    }
  });

  it('writes no statement twice', () =>
  {
    assert.equal(new Set(statements).size, statements.length);
  });

  it('keeps a DELETE free of the faults of an UPDATE', () =>
  {
    const deletes = statements.filter((statement) => statement.startsWith('DELETE'));

    assert.ok(deletes.length > 0);
    assert.deepEqual(deletes.filter((statement) => / SET |missing_source/u.test(statement)), []);
  });
});
