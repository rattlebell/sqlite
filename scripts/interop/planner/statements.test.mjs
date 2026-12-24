import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodings } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { buildJoin } from './joins.mjs';
import { buildStatement } from './statements.mjs';
import { buildJoinedTables, buildTable } from './tables.mjs';

const generators = [
  { name: 'statements over one table', buildTables: buildTable, build: buildStatement },
  { name: 'joins', buildTables: buildJoinedTables, build: buildJoin },
];

const buildTexts = ({ buildTables, build }, seed, encoding) =>
{
  const random = createRandom(seed);

  return Array.from({ length: 50 }, () =>
  {
    const tables = buildTables(random, encoding);

    return [...tables.setup, ...Array.from({ length: 10 }, () => build(random, tables, encoding))];
  }).flat();
};

for (const generator of generators)
{
  test(`${generator.name}: gives the same texts for the same seed, and others for another one`, () =>
  {
    for (const encoding of encodings)
    {
      assert.deepEqual(buildTexts(generator, 3, encoding), buildTexts(generator, 3, encoding));
      assert.notDeepEqual(buildTexts(generator, 3, encoding), buildTexts(generator, 4, encoding));
    }
  });

  test(`${generator.name}: leaves no part of a text without its words`, () =>
  {
    for (const encoding of encodings)
    {
      for (const text of buildTexts(generator, 5, encoding))
      {
        assert.doesNotMatch(text, /undefined|\bnull\b|\[object/u);
      }
    }
  });
}
