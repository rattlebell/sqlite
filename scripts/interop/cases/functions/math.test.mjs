import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseDistanceTable } from './math.mjs';

describe('parseDistanceTable', () =>
{
  it('gives each function of a row the steps of the row', () =>
  {
    const readme = [
      '| Steps | Functions     |',
      '| ----- | ------------- |',
      '| 0     | `ceil`, `mod` |',
      '| 2     | `log10`       |',
      '',
      '`log(B,X)` is a quotient.',
    ].join('\n');

    assert.deepEqual([...parseDistanceTable(readme)], [['ceil', 0], ['mod', 0], ['log10', 2]]);
  });

  it('gives none for a text without the table', () =>
  {
    assert.equal(parseDistanceTable('# sqlite_functions').size, 0);
  });
});
