import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { rowCases } from './cases/rows.mjs';
import { autoVacuumModes } from './layouts.mjs';

// { firstWriter, layout, autoVacuum } of each case that stands for one layout, by its name.
const layoutCases = rowCases.flatMap(({ name }) =>
{
  const match = /^rows: written by (\w+), \w+, \w+, (.* auto-vacuum (\w+))$/u.exec(name);

  return match === null ? [] : [{ firstWriter: match[1], layout: match[2], autoVacuum: match[3] }];
});

const findFirstWriters = (cases) => new Set(cases.map(({ firstWriter }) => firstWriter));

describe('rowCases', () =>
{
  it('begin with two different writers for each layout', () =>
  {
    const layouts = Map.groupBy(layoutCases, ({ layout }) => layout);
    assert.equal(layouts.size, 72);

    for (const [layout, cases] of layouts)
    {
      assert.equal(findFirstWriters(cases).size, 2, layout);
    }
  });

  it('have each writer make files of each auto-vacuum mode', () =>
  {
    for (const mode of autoVacuumModes)
    {
      const cases = layoutCases.filter(({ autoVacuum }) => autoVacuum === mode);
      assert.deepEqual([...findFirstWriters(cases)].toSorted(), ['programs', 'sqlite3', 'trees'], mode);
    }
  });
});
