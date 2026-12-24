import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodings } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { buildStatement } from './statements.mjs';
import { buildTable } from './tables.mjs';

const buildTexts = (seed, encoding) =>
{
  const random = createRandom(seed);

  return Array.from({ length: 50 }, () =>
  {
    const table = buildTable(random, encoding);

    return [...table.setup, ...Array.from({ length: 10 }, () => buildStatement(random, table, encoding))];
  }).flat();
};

test('gives the same tables and statements for the same seed, and others for another one', () =>
{
  for (const encoding of encodings)
  {
    assert.deepEqual(buildTexts(3, encoding), buildTexts(3, encoding));
    assert.notDeepEqual(buildTexts(3, encoding), buildTexts(4, encoding));
  }
});

test('leaves no part of a statement without its text', () =>
{
  for (const encoding of encodings)
  {
    for (const text of buildTexts(5, encoding))
    {
      assert.doesNotMatch(text, /undefined|\bnull\b|\[object/u);
    }
  }
});
