import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildSeries } from '../random.mjs';
import { createMutationSource } from '../syntax/mutations.mjs';
import { schemaTree } from '../trees.mjs';
import { encodeText } from '../values.mjs';
import { buildRowDamage, parseStoredRow } from './stored-rows.mjs';

const buildRow = (rowid, kind, name, root, sql, encoding) =>
{
  const texts = [kind, name, name].map((text) => encodeText(text, encoding));

  return parseStoredRow([`i:${rowid}`, ...texts, `i:${root}`, sql === null ? 'null' : encodeText(sql, encoding)].join(','));
};

describe('parseStoredRow', () =>
{
  it('gives the rowid as a number of SQL and each column as its word', () =>
  {
    assert.deepEqual(buildRow(7, 'index', 'é', 3, null, 'UTF-16be'), {
      rowid: '7',
      type: encodeText('index', 'UTF-16be'),
      name: 't:00e9',
      tbl_name: 't:00e9',
      rootpage: 'i:3',
      sql: 'null',
    });
  });
});

describe('buildRowDamage', () =>
{
  const params = {
    rows: [
      buildRow(1, 'table', 't', 2, 'CREATE TABLE t(a UNIQUE)', 'UTF-8'),
      buildRow(2, 'index', 'sqlite_autoindex_t_1', 3, null, 'UTF-8'),
      buildRow(3, 'view', 'v', 0, 'CREATE VIEW v AS SELECT 1', 'UTF-8'),
    ],
    encoding: 'UTF-8',
    source: createMutationSource(['CREATE INDEX i ON t(a)']),
  };

  const buildDamages = (seed) => buildSeries(seed, 2000, (random) => buildRowDamage(random, params));

  it('gives the same statements for the same seed', () =>
  {
    assert.deepEqual(buildDamages(1), buildDamages(1));
    assert.notDeepEqual(buildDamages(1), buildDamages(2));
  });

  it('changes each column, moves, copies, and deletes a row that is there', () =>
  {
    const damages = buildDamages(0);
    const starts = schemaTree.columns.map((column) => `UPDATE sqlite_schema SET ${column} = `);

    for (const start of [...starts, 'UPDATE sqlite_schema SET rowid = ', 'INSERT INTO ', 'DELETE FROM '])
    {
      assert.ok(damages.some((damage) => damage.startsWith(start)), start);
    }

    assert.ok(damages.every((damage) => /^[^;]* WHERE rowid = [123];$/u.test(damage)));
  });

  it('gives no row the roots 0 and 1, which the package refuses and SQLite does not', () =>
  {
    assert.ok(buildDamages(3).every((damage) => !/ rootpage = [01] /u.test(damage)));
  });
});
