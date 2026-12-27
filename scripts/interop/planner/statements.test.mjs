import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodings } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { buildJoin } from './joins.mjs';
import { buildViewedTables } from './derived-sources.mjs';
import { buildChangeWithQueries, canGiveRandomRowid } from './random-changes.mjs';
import { buildStatement } from './statements.mjs';
import { buildJoinedTables, buildTable } from './tables.mjs';

// A change with queries is long, so fewer of them do.
const generators = [
  { name: 'changes with queries', databaseCount: 8, buildTables: buildViewedTables, build: buildChangeWithQueries },
  { name: 'statements over one table', databaseCount: 50, buildTables: buildTable, build: buildStatement },
  { name: 'joins', databaseCount: 50, buildTables: buildJoinedTables, build: buildJoin },
];

const buildTexts = ({ databaseCount, buildTables, build }, seed, encoding) =>
{
  const random = createRandom(seed);

  return Array.from({ length: databaseCount }, () =>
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

test('takes the next rowid for a random one behind a high rowid alone, and not behind another high value', () =>
{
  const [withRowid, withoutRowid] = [{ keys: ['rowid', '_rowid_', 'oid'] }, { keys: ['a'] }];

  assert.equal(canGiveRandomRowid(withRowid, ['i:9223372036854775807,null']), true);
  assert.equal(canGiveRandomRowid(withRowid, ['i:-1,null', 'i:9223372036854775804,null']), true);
  assert.equal(canGiveRandomRowid(withRowid, ['i:5,i:9223372036854775807', 'i:9223372036854775803,null']), false);
  assert.equal(canGiveRandomRowid(withoutRowid, ['i:9223372036854775807']), false);
});
