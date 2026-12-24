import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findRowDifferences } from './row-differences.mjs';

describe('findRowDifferences', () =>
{
  const pairs = [
    { name: 'a broken byte and the character that stands for one', sqlite: 't:ff', package: 't:efbfbd' },
    { name: 'two broken bytes', sqlite: 't:80', package: 't:ff' },
    { name: 'an integer and its text', sqlite: 'i:1', package: 't:31' },
    { name: 'NULL and the text null', sqlite: 'null', package: 't:6e756c6c' },
  ];

  for (const pair of pairs)
  {
    it(`tells ${pair.name} apart, with the words of both`, () =>
    {
      const rows = { sqliteRows: [`i:7,${pair.sqlite}`], packageRows: [`i:7,${pair.package}`] };
      const [difference, ...others] = findRowDifferences('the rows of t', rows, 'UTF-8');

      assert.deepEqual(others, []);
      assert.ok(difference.startsWith('the rows of t\nsqlite3: 7|'));
      assert.ok(difference.includes(`[i:7,${pair.sqlite}]\npackage: 7|`));
      assert.ok(difference.endsWith(`[i:7,${pair.package}]`));
    });
  }

  it('finds none in equal words, also in those of a broken byte, and one in a missing row', () =>
  {
    const rows = ['i:1,t:ff', 'null,t:'];

    assert.deepEqual(findRowDifferences('t', { sqliteRows: rows, packageRows: [...rows] }, 'UTF-16le'), []);
    assert.deepEqual(findRowDifferences('t', { sqliteRows: [], packageRows: [] }, 'UTF-8'), []);
    assert.equal(findRowDifferences('t', { sqliteRows: rows, packageRows: rows.slice(1) }, 'UTF-8').length, 1);
  });
});
