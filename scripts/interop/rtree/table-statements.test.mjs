import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRandom } from '../random.mjs';
import { buildBoxTable } from './box-tables.mjs';
import { buildPolygonTable } from './polygon-tables.mjs';
import { buildFilledTable, writeChange, writeQuery } from './table-statements.mjs';

const buildTexts = (seed) =>
{
  const random = createRandom(seed);

  return Array.from({ length: 50 }, () =>
  {
    const table = random.pickFrom([buildBoxTable, buildPolygonTable])(random);
    const statements = Array.from({ length: 10 }, () => [writeChange(random, table), writeQuery(random, table)]);

    return [...buildFilledTable(random, table, 20), ...statements.flat()];
  }).flat();
};

test('gives the same tables and statements for the same seed, and others for another one', () =>
{
  assert.deepEqual(buildTexts(3), buildTexts(3));
  assert.notDeepEqual(buildTexts(3), buildTexts(4));
});

test('leaves no part of a statement without its text', () =>
{
  for (const text of buildTexts(5))
  {
    assert.doesNotMatch(text, /undefined|\bnull\b|\[object|, ,|\( *,/u);
  }
});

// sqlite3 and the package refuse a malformed statement alike, so the comparison would not tell of one.
test('begins every statement with whole words', () =>
{
  const alternative = '( OR (ABORT|ROLLBACK|FAIL|IGNORE|REPLACE))?';
  const beginning = new RegExp(
    `^(CREATE VIRTUAL TABLE r |INSERT${alternative} INTO r\\(|UPDATE${alternative} r SET |DELETE FROM r( |$)|SELECT )`,
    'u',
  );

  for (const text of buildTexts(7))
  {
    assert.match(text, beginning);
  }
});

test('has no term beside an equality of the same column', () =>
{
  for (const text of buildTexts(6))
  {
    const terms = /^(?!INSERT).* WHERE (.*)$/u.exec(text)?.[1].split(' AND ').map((term) => term.split(' ')) ?? [];
    const equal = terms.filter(([, operator]) => operator === '=').map(([column]) => column);

    for (const column of equal)
    {
      assert.equal(terms.filter(([other]) => other === column).length, 1, text);
    }
  }
});
