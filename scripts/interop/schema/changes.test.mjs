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

  it('alters and drops a table under its name in any quotes', () =>
  {
    const spellings = ['"the ""t"""', '`the "t"`', '[the "t"]'];
    const statements = buildMany([table]).filter((statement) => /^(?:alter|drop)\b/iu.test(statement));

    assert.ok(statements.every((statement) => spellings.some((spelling) => statement.includes(spelling))));
    assert.ok(spellings.every((spelling) => statements.some((statement) => statement.includes(spelling))));
    assert.ok(statements.some((statement) => statement.startsWith('ALTER TABLE ')));
    assert.ok(statements.some((statement) => statement.startsWith('DROP table ')));
  });

  it('creates something over a table', () =>
  {
    assert.ok(buildMany([table]).some((statement) => statement.startsWith('CREATE ')));
  });

  it('only drops what is no table', () =>
  {
    assert.ok(buildMany([index]).every((statement) => statement.startsWith('DROP')));
  });
});
