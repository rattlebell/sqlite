import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildJsonb, damageJsonb, elementTypes, labelA, nestJsonb, pickAbbreviation, pickJsonScalar, pickJsonText, pickPath,
  wrapJsonb,
} from './json.mjs';
import { createRandom } from './random.mjs';

const pickMany = (pick) =>
{
  const random = createRandom(1);

  return Array.from({ length: 2000 }, () => pick(random));
};

const isJson = (text) =>
{
  try
  {
    JSON.parse(text);

    return true;
  }
  catch
  {
    return false;
  }
};

// The place behind the element at start, whose children fill it.
const walkElement = (jsonb, start) =>
{
  const code = jsonb[start] >> 4;
  const type = jsonb[start] & 0x0f;
  const sizeBytes = { 12: 1, 13: 2, 14: 4, 15: 8 }[code] ?? 0;
  const payloadStart = start + 1 + sizeBytes;
  const size = sizeBytes === 0 ? code : Number(`0x${jsonb.subarray(start + 1, payloadStart).toString('hex')}`);
  const end = payloadStart + size;
  let children = 0;

  assert.ok(type <= 12 && end <= jsonb.length);

  for (let place = payloadStart; type >= 11 && place < end; children++)
  {
    place = walkElement(jsonb, place);
    assert.ok(place <= end);
  }

  assert.ok(type !== 12 || children % 2 === 0);

  return end;
};

describe('the texts of JSON', () =>
{
  it('hold JSON and what is none', () =>
  {
    for (const texts of [pickMany(pickJsonText), pickMany(pickJsonScalar)])
    {
      const count = texts.filter(isJson).length;

      assert.ok(count > 200 && count < 1800, `${count}`);
    }
  });

  it('come again with their seed', () =>
  {
    assert.deepEqual(pickMany(pickJsonText), pickMany(pickJsonText));
  });
});

describe('the paths', () =>
{
  it('begin with $ but for a few', () =>
  {
    const count = pickMany(pickPath).filter((path) => path.startsWith('$')).length;

    assert.ok(count > 1800 && count < 2000, `${count}`);
  });

  it('end no line, since an error holds its path', () =>
  {
    const texts = [...pickMany(pickPath), ...pickMany(pickAbbreviation)];

    assert.deepEqual(texts.filter((text) => /[\n\r\u{2028}\u{2029}]/u.test(text)), []);
  });
});

describe('wrapJsonb', () =>
{
  const toHeader = (size, headerLength) =>
  {
    const element = wrapJsonb(elementTypes.array, Buffer.alloc(size), headerLength);

    return element.subarray(0, element.length - size).toString('hex');
  };

  it('writes the shortest header that has the size', () =>
  {
    const headers = [0, 11, 12, 255, 256, 65535, 65536].map((size) => toHeader(size));

    assert.deepEqual(headers, ['0b', 'bb', 'cb0c', 'cbff', 'db0100', 'dbffff', 'eb00010000']);
  });

  it('writes a header of the length it is given, and none that is too short for the size', () =>
  {
    const headers = [1, 2, 3, 5, 9].map((length) => toHeader(5, length));

    assert.deepEqual(headers, ['5b', 'cb05', 'db0005', 'eb00000005', 'fb0000000000000005']);
    assert.throws(() => toHeader(12, 1), /no header of 1 bytes has the size 12/u);
  });
});

describe('nestJsonb', () =>
{
  it('puts the number 1 into containers behind the prefix of each', () =>
  {
    const nest = (...options) => nestJsonb(...options).toString('hex');

    assert.equal(nest(0, elementTypes.array, Buffer.alloc(0)), '1331');
    assert.equal(nest(2, elementTypes.array, Buffer.alloc(0)), '3b2b1331');
    assert.equal(nest(2, elementTypes.object, labelA, 3), 'dc00091761dc000417611331');
  });
});

describe('buildJsonb', () =>
{
  it('gives one element, whose children fill it, with headers of each length', () =>
  {
    const blobs = pickMany(buildJsonb);

    for (const jsonb of blobs)
    {
      assert.equal(walkElement(jsonb, 0), jsonb.length);
    }

    for (const code of [0, 11, 12, 13, 14, 15])
    {
      assert.ok(blobs.some((jsonb) => jsonb[0] >> 4 === code), `${code}`);
    }
  });
});

describe('damageJsonb', () =>
{
  it('changes most blobs, and leaves the one it takes as it was', () =>
  {
    const random = createRandom(2);
    const blobs = pickMany(buildJsonb);
    const copies = blobs.map((jsonb) => jsonb.toString('hex'));
    const damaged = blobs.map((jsonb) => damageJsonb(random, jsonb).toString('hex'));

    assert.deepEqual(blobs.map((jsonb) => jsonb.toString('hex')), copies);
    assert.ok(damaged.filter((hex, i) => hex !== copies[i]).length > 1800);
  });
});
