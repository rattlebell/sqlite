import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from '../random.mjs';
import { encodeText } from '../values.mjs';
import { buildSchemaChange, parseObject } from './changes.mjs';

const encode = (text) => encodeText(text, 'UTF-8');

describe('parseObject', () =>
{
  it('gives a table with its columns', () =>
  {
    const columns = encode(['a', 'b c'].join(String.fromCodePoint(0x1f)));

    assert.deepEqual(parseObject([encode('temp'), encode('table'), encode('t,u'), columns].join(',')), {
      database: 'temp',
      type: 'table',
      name: 't,u',
      columns: ['a', 'b c'],
    });
  });

  it('gives an object without columns one without a name', () =>
  {
    assert.deepEqual(parseObject([encode('main'), encode('view'), encode('v'), 'null'].join(',')).columns, ['']);
  });
});

describe('buildSchemaChange', () =>
{
  const table = { database: 'main', type: 'table', name: 'the "t"', columns: ['a', 'b c'] };
  const index = { database: 'main', type: 'index', name: 'i', columns: [''] };
  const buildMany = (objects) =>
  {
    const random = createRandom(1);

    return Array.from({ length: 200 }, () => buildSchemaChange(random, objects));
  };

  it('alters and drops a table under its quoted name', () =>
  {
    const statements = buildMany([table]);

    assert.ok(statements.every((statement) => statement.includes('"the ""t"""')));
    assert.ok(statements.some((statement) => statement.startsWith('ALTER TABLE ')));
    assert.ok(statements.some((statement) => statement.startsWith('DROP table ')));
  });

  it('only drops what is no table', () =>
  {
    assert.ok(buildMany([index]).every((statement) => statement.startsWith('DROP ')));
  });
});
