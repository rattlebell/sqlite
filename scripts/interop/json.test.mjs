import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildJsonb, damageJsonb, pickAbbreviation, pickJsonScalar, pickJsonText, pickPath } from './json.mjs';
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
