import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  pickDamagedBlobWord, pickPolygon, pickPolygonBlobWord, pickPolygonPair, pickPolygonText, polygonToBlob, polygonToText,
} from './polygons.mjs';
import { createRandom } from './random.mjs';

const pickMany = (pick) =>
{
  const random = createRandom(1);

  return Array.from({ length: 2000 }, () => pick(random));
};

const triangle = [[0, 0], [1.5, 0], [0, -2]];

describe('polygonToBlob', () =>
{
  it('writes the number of the vertices and each coordinate in the order it is told', () =>
  {
    const coordinates = '00000000000000000000c03f0000000000000000000000c0';
    assert.equal(polygonToBlob(triangle, true).toString('hex'), `01000003${coordinates}`);
    assert.equal(
      polygonToBlob(triangle, false).toString('hex'),
      '0000000300000000000000003fc000000000000000000000c0000000',
    );
  });
});

describe('pickPolygon', () =>
{
  it('gives at least three vertices of two numbers each', () =>
  {
    const polygons = pickMany(pickPolygon);

    assert.ok(polygons.every((polygon) => polygon.length >= 3));
    assert.ok(polygons.flat(2).every((coordinate) => typeof coordinate === 'number'));
    assert.ok(polygons.flat().every((vertex) => vertex.length === 2));
  });

  it('gives upright edges, equal vertices, coordinates that are no numbers, and long polygons', () =>
  {
    const polygons = pickMany(pickPolygon);

    assert.ok(polygons.some((polygon) => polygon[0][0] === polygon[1][0] && polygon[0][1] !== polygon[1][1]));
    assert.ok(polygons.some((polygon) => `${polygon[0]}` === `${polygon[1]}`));
    assert.ok(polygons.flat(2).some((coordinate) => Number.isNaN(coordinate)));
    assert.ok(polygons.some((polygon) => polygon.length > 39));
  });
});

describe('pickPolygonPair', () =>
{
  it('gives two polygons, some of them the same and some of them different', () =>
  {
    const pairs = pickMany(pickPolygonPair);
    const equalPairs = pairs.filter(([first, second]) => JSON.stringify(first) === JSON.stringify(second));

    assert.ok(pairs.flat().every((polygon) => polygon.length >= 3));
    assert.ok(equalPairs.length > 50 && equalPairs.length < 1000);
  });
});

describe('the texts of a polygon', () =>
{
  it('are JSON that closes, with the numbers in some form of JSON', () =>
  {
    const texts = pickMany((random) => polygonToText(random, triangle)).filter((text) => !/[[,]\s*-?\./u.test(text));
    const polygons = texts.map((text) => JSON.parse(text));

    assert.ok(texts.length > 1900);
    assert.ok(polygons.every((polygon) => polygon.length === 4 && `${polygon[0]}` === `${polygon[3]}`));
    assert.ok(polygons.every(([, [x, y]]) => x === 1.5 && y === 0));
  });

  it('are damaged in part', () =>
  {
    const isJson = (text) =>
    {
      try
      {
        return Array.isArray(JSON.parse(text));
      }
      catch
      {
        return false;
      }
    };
    const soundCount = pickMany((random) => pickPolygonText(random, triangle)).filter(isJson).length;

    assert.ok(soundCount > 800 && soundCount < 1700);
  });
});

describe('the words of a polygon', () =>
{
  it('are its blob in either order', () =>
  {
    const words = new Set(pickMany((random) => pickPolygonBlobWord(random, triangle)));

    assert.deepEqual([...words].map((word) => word.slice(0, 10)).toSorted(), ['b:00000003', 'b:01000003']);
  });

  it('are damaged in many ways', () =>
  {
    const words = new Set(pickMany((random) => pickDamagedBlobWord(random, pickPolygon(random))));

    assert.ok(words.size > 1000);
    assert.ok([...words].every((word) => /^b:(?:[0-9a-f]{2})*$/u.test(word)));
  });
});
