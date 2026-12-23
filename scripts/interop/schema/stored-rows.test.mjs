import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from '../random.mjs';
import { createMutationSource } from '../syntax/mutations.mjs';
import { encodeText } from '../values.mjs';
import { buildRowDamage, formatStoredRow, parseStoredRow } from './stored-rows.mjs';

const buildRow = (rowid, kind, name, root, sql, encoding) =>
{
  const texts = [kind, name, name].map((text) => encodeText(text, encoding));

  return parseStoredRow([`i:${rowid}`, ...texts, `i:${root}`, sql === null ? 'null' : encodeText(sql, encoding)].join(','));
};

describe('parseStoredRow', () =>
{
  it('gives a row that formatStoredRow shows with its texts decoded', () =>
  {
    const row = buildRow(7, 'table', 'é', 3, 'CREATE TABLE é(a)', 'UTF-16be');

    assert.equal(row.rootpage, 'i:3');
    assert.equal(formatStoredRow(row, 'UTF-16be'), '7|table|é|é|3|CREATE TABLE é(a)');
    assert.equal(formatStoredRow(buildRow(1, 'index', 'i', 4, null, 'UTF-8'), 'UTF-8'), '1|index|i|i|4|null');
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

  const buildDamages = (seed) =>
  {
    const random = createRandom(seed);

    return Array.from({ length: 2000 }, () => buildRowDamage(random, params));
  };

  it('gives the same statements for the same seed', () =>
  {
    assert.deepEqual(buildDamages(1), buildDamages(1));
    assert.notDeepEqual(buildDamages(1), buildDamages(2));
  });

  it('changes each column, moves, copies, and deletes a row that is there', () =>
  {
    const damages = buildDamages(0);
    const starts = ['type', 'name', 'tbl_name', 'rootpage', 'sql'].map((column) => `UPDATE sqlite_schema SET ${column} = `);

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
