import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeReal } from '../values.mjs';
import { normalizeRow, parseQuotedRows } from './quoted-rows.mjs';

describe('parseQuotedRows', () =>
{
  const values = [
    { name: 'an integer', output: '-12', word: 'i:-12' },
    { name: 'a real that is whole', output: '1.0', word: encodeReal(1) },
    { name: 'a real with an exponent', output: '4.9406564584124654e-324', word: encodeReal(5e-324) },
    { name: 'an infinity', output: '-9.0e+999', word: encodeReal(-Infinity) },
    { name: 'NULL', output: 'NULL', word: 'null' },
    { name: 'the text NULL', output: "'NULL'", word: 't:4e554c4c' },
    { name: 'the text of an integer', output: "'1'", word: 't:31' },
    { name: 'a blob', output: "x'00ff'", word: 'b:00ff' },
    { name: 'the text of a blob', output: "'x''00'','", word: 't:78273030272c' },
    { name: 'a text with control characters', output: String.raw`unistr('a\u000a\\''')`, word: 't:610a5c27' },
    { name: 'a backslash without unistr', output: String.raw`'\u0001'`, word: 't:5c7530303031' },
    { name: 'a damaged text', output: "'A\u00ff'", word: 't:41ff' },
    { name: 'an empty text', output: "''", word: 't:' },
  ];

  for (const value of values)
  {
    it(`reads ${value.name}`, () =>
    {
      assert.deepEqual(parseQuotedRows(`${value.output},7\n${value.output}\n`), [`${value.word},i:7`, value.word]);
    });
  }

  it('reads no row out of nothing, and refuses what is no value', () =>
  {
    assert.deepEqual(parseQuotedRows(''), []);
    assert.throws(() => parseQuotedRows('1\nnonsense\n'), /no value of the mode quote: nonsense/u);
    assert.throws(() => parseQuotedRows('1'), /no value of the mode quote/u);
  });

  it('leaves out a row without a column, and takes no value for one that is missing', () =>
  {
    assert.deepEqual(parseQuotedRows('\n\n1,2\n\n'), ['i:1,i:2']);
    assert.throws(() => parseQuotedRows('1,\n'), /no value of the mode quote/u);
  });
});

describe('normalizeRow', () =>
{
  it('drops the sign of a zero and what stands behind a NUL', () =>
  {
    assert.equal(normalizeRow(`${encodeReal(-0)},t:610062,b:0061,i:0`), `${encodeReal(0)},t:61,b:0061,i:0`);
  });

  it('keeps a pair of zeros that is no byte', () =>
  {
    assert.equal(normalizeRow('t:1001'), 't:1001');
  });
});
