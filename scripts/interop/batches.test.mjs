import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildBatch, createModel, formatModelRows } from './batches.mjs';
import { createRandom } from './random.mjs';
import { itemTable } from './trees.mjs';
import { decodeText, encodeText, toSqlLiteral } from './values.mjs';

const layout = { pageSize: 512, reserved: 0, encoding: 'UTF-8', autoVacuum: 'none' };

const buildBatches = (seed) =>
{
  const random = createRandom(seed);
  const model = createModel();
  const batches = [0, 1, 2].map((round) => buildBatch(random, model, layout, round));

  return { model: model, operations: batches.flat() };
};

describe('buildBatch', () =>
{
  it('repeats with its seed', () =>
  {
    assert.deepEqual(buildBatches(1), buildBatches(1));
    assert.notDeepEqual(buildBatches(1), buildBatches(2));
  });

  it('names the values each change replaces, and leaves a model of what stays', () =>
  {
    const { model, operations } = buildBatches(3);
    const rows = new Map();

    for (const { type, table, rowid, values, previousValues } of operations)
    {
      if (table !== itemTable)
      {
        continue;
      }

      assert.deepEqual(previousValues, rows.get(rowid) ?? null);

      if (type === 'putRow')
      {
        rows.set(rowid, values);
      }
      else
      {
        rows.delete(rowid);
      }
    }

    assert.deepEqual(model.rows.get(itemTable.name), rows);
  });
});

describe('formatModelRows', () =>
{
  it('orders by the number of the rowid', () =>
  {
    const model = createModel();
    model.rows.set(itemTable.name, new Map([10n, -(2n ** 63n), 9n].map((rowid) => [rowid, ['null', 'i:1', 't:']])));

    assert.equal(
      formatModelRows(model, itemTable),
      '-9223372036854775808=null,i:1,t:;9=null,i:1,t:;10=null,i:1,t:',
    );
  });
});

describe('the words of values', () =>
{
  it('hold a text as the bytes of its encoding', () =>
  {
    assert.equal(encodeText('aé', 'UTF-8'), 't:61c3a9');
    assert.equal(encodeText('aé', 'UTF-16le'), 't:6100e900');
    assert.equal(encodeText('aé', 'UTF-16be'), 't:006100e9');

    for (const encoding of ['UTF-8', 'UTF-16le', 'UTF-16be'])
    {
      assert.equal(decodeText(encodeText('aé🙂', encoding), encoding), 'aé🙂');
    }
  });

  it('become the SQL of the same value', () =>
  {
    assert.deepEqual(['null', 'i:-5', 'r:3ff8000000000000', 't:61', 'b:00ff', 'b:'].map(toSqlLiteral), [
      'NULL',
      '-5',
      "ieee754_from_blob(x'3ff8000000000000')",
      "CAST(x'61' AS TEXT)",
      "x'00ff'",
      "x''",
    ]);
  });
});
