import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodings } from './layouts.mjs';
import {
  buildEdgeValues, countBytes, damagedHexes, formatRow, recodeWord, takeBytesAs, toHex, toSqlLiteral,
} from './values.mjs';

describe('the bytes of a word', () =>
{
  it('stand behind its type, and may be none', () =>
  {
    assert.deepEqual(['t:c3a9', 'b:00', 't:'].map(toHex), ['c3a9', '00', '']);
    assert.deepEqual(['t:c3a9', 'b:00', 't:'].map(countBytes), [2, 1, 0]);
  });

  it('go from a text to a blob and back', () =>
  {
    assert.equal(takeBytesAs('b', 't:c3a9'), 'b:c3a9');
    assert.equal(takeBytesAs('t', 'b:'), 't:');
  });
});

describe('toSqlLiteral', () =>
{
  it('gives the text of JSON its subtype through json()', () =>
  {
    assert.deepEqual(['t:5b5d', 'b:5b5d', 'j:5b5d'].map(toSqlLiteral), [
      "CAST(x'5b5d' AS TEXT)",
      "x'5b5d'",
      "json(CAST(x'5b5d' AS TEXT))",
    ]);
  });
});

describe('recodeWord', () =>
{
  it('gives the word of the same text in another encoding, and any other word as it is', () =>
  {
    assert.equal(recodeWord('t:c3a9', 'UTF-8', 'UTF-16be'), 't:00e9');
    assert.equal(recodeWord('t:00e9', 'UTF-16be', 'UTF-8'), 't:c3a9');
    assert.equal(recodeWord('b:c3a9', 'UTF-8', 'UTF-16be'), 'b:c3a9');
    assert.equal(recodeWord('null', 'UTF-8', 'UTF-16le'), 'null');
  });

  it('keeps bytes that are no text where the encoding stays', () =>
  {
    assert.equal(recodeWord('t:80ff', 'UTF-8', 'UTF-8'), 't:80ff');
  });

  // The right sides are what sqlite3 gives for the texts of a database in UTF-16be.
  it('reads bytes of UTF-8 that are no whole text as SQLite does', () =>
  {
    const recoded = ['5defbf', '80', 'ff', 'c080', 'eda080', 'f09f9880', '61c3'].map((hex) =>
      recodeWord(`t:${hex}`, 'UTF-8', 'UTF-16be'));

    assert.deepEqual(recoded, [
      't:005d03ff', 't:0080', 't:fffd', 't:fffd', 't:fffd', 't:d83dde00', 't:0061fffd',
    ]);
  });
});

describe('formatRow', () =>
{
  it('decodes the texts, shows an integer without its type, and keeps that of a blob', () =>
  {
    assert.equal(formatRow('i:7,t:00e9,null,b:00e9,t:', 'UTF-16be'), '7|é|null|b:00e9|');
    assert.equal(formatRow('i:-1,t:2c7c', 'UTF-8'), '-1|,|');
  });
});

describe('damagedHexes', () =>
{
  it('holds bytes alone that are no whole text in their encoding', () =>
  {
    for (const encoding of encodings)
    {
      for (const hex of damagedHexes[encoding])
      {
        // The names of the encodings of TextDecoder, in lower case, are those of SQLite.
        const decoder = new TextDecoder(encoding.toLowerCase(), { fatal: true });

        assert.throws(() => decoder.decode(Buffer.from(hex, 'hex')), TypeError, `${hex} in ${encoding}`);
      }
    }
  });
});

describe('buildEdgeValues', () =>
{
  it('has every damaged text in UTF-8, and those of whole code units in UTF-16', () =>
  {
    const words = Object.values(damagedHexes).flat().map((hex) => `t:${hex}`);
    const evenWords = words.filter((word) => word.length % 4 === 2);

    assert.ok(evenWords.length < words.length);
    assert.deepEqual(words.filter((word) => !buildEdgeValues('UTF-8').includes(word)), []);

    for (const encoding of ['UTF-16le', 'UTF-16be'])
    {
      const edges = buildEdgeValues(encoding);

      assert.deepEqual(evenWords.filter((word) => !edges.includes(word)), []);
      assert.deepEqual(edges.filter((word) => word.startsWith('t:') && word.length % 4 !== 2), []);
    }
  });
});
