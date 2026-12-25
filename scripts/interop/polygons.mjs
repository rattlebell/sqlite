import { encodeBlob } from './values.mjs';

// Polygons for the cases over Geopoly: random ones and pairs that are close to each other, and their blobs and texts,
// whole and damaged. A polygon is a list of vertices [x, y], without the first one again at its end.

const BLOB_HEADER_BYTES = 4;
const VERTEX_BYTES = 8;

const buildVertices = (count, buildVertex) =>
{
  return Array.from({ length: count }, (_, i) => buildVertex(i, count));
};

const pickVertexCount = (random) =>
{
  return 3 + random.pickBelow(random.pickFrom([1, 2, 4, 8, 20]));
};

// On a small grid, so that edges cross and touch, stand upright, and lie on each other, and vertices are equal.
const pickGridPolygon = (random) =>
{
  const size = random.pickFrom([2, 3, 4, 6, 12]);

  return buildVertices(pickVertexCount(random), () => [random.pickBelow(size), random.pickBelow(size)]);
};

const pickRectangle = (random) =>
{
  const [left, bottom] = [random.pickBelow(6), random.pickBelow(6)];
  const [right, top] = [left + 1 + random.pickBelow(4), bottom + 1 + random.pickBelow(4)];

  return [[left, bottom], [right, bottom], [right, top], [left, top]];
};

// Around a point, convex where every radius is the same.
const pickRoundPolygon = (random) =>
{
  const [centerX, centerY] = [random.pickBelow(5), random.pickBelow(5)];
  const isConvex = random.pickBelow(2) === 0;
  const radius = 1 + random.pickBelow(4);

  return buildVertices(pickVertexCount(random), (i, count) =>
  {
    const ownRadius = isConvex ? radius : radius * (1 + random.pickBelow(8)) / 8;
    const angle = 2 * Math.PI * i / count;

    return [centerX + ownRadius * Math.cos(angle), centerY + ownRadius * Math.sin(angle)];
  });
};

// Teeth side by side, of which the sweep over the polygon meets many at once.
const pickComb = (random) =>
{
  const teeth = 2 + random.pickBelow(12);
  const points = buildVertices(teeth * 2, (i) => [i % 2 === 0 ? 0 : 1 + random.pickBelow(5), i]);

  return random.pickBelow(2) === 0 ? [...points, [-1, 2 * teeth], [-1, 0]] : points.map(([x, y]) => [y, x]);
};

const pickLongPolygon = (random) =>
{
  const size = random.pickFrom([4, 30, 1000]);

  return buildVertices(40 + random.pickBelow(100), () => [random.pickBelow(size), random.pickBelow(size)]);
};

const pickFraction = (random) => random.pickBelow(2 ** 32) / 2 ** 32;

const pickScatteredPolygon = (random) =>
{
  const size = random.pickFrom([1, 1e-3, 1e5, 1e-40, 1e30, 1e38]);

  const pickCoordinate = () => (pickFraction(random) - 0.25) * size;

  return buildVertices(pickVertexCount(random), () => [pickCoordinate(), pickCoordinate()]);
};

// Coordinates at the ends of a real of 32 bits, the two infinities, and a NaN.
const edgeCoordinates = [
  ...[0, -0, 1, -1, 0.1, 1e-45, -1e-45, 1.1754943508222875e-38, 3.4028234663852886e38, -3.4028234663852886e38],
  ...[16777216, 16777217, 8388609.5, Infinity, -Infinity, NaN],
];

const pickEdgePolygon = (random) =>
{
  const pickCoordinate = () => random.pickFrom(random.pickBelow(3) === 0 ? edgeCoordinates : [0, 1, 2, 3]);

  return buildVertices(pickVertexCount(random), () => [pickCoordinate(), pickCoordinate()]);
};

export const pickPolygon = (random) =>
{
  const pick = random.pickFrom([
    ...[pickGridPolygon, pickGridPolygon, pickGridPolygon, pickRectangle, pickRectangle, pickRoundPolygon],
    ...[pickRoundPolygon, pickComb, pickScatteredPolygon, pickEdgePolygon],
  ]);

  return random.pickBelow(60) === 0 ? pickLongPolygon(random) : pick(random);
};

// The same polygon, or one that shares a vertex, an edge, or an area with it.
const pickNeighbour = (random, polygon) =>
{
  const xs = polygon.map(([x]) => x);
  const ys = polygon.map(([, y]) => y);
  const middle = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const start = random.pickBelow(polygon.length);
  const place = random.pickBelow(polygon.length);
  const other = pickPolygon(random);
  const shift = [random.pickBelow(5) - 2, random.pickBelow(5) - 2];
  const factor = random.pickFrom([0.25, 0.5, 0.75, 0.999, 1.5, 2, -1]);

  return random.pickFrom([
    () => polygon,
    () => polygon.toReversed(),
    () => [...polygon.slice(start), ...polygon.slice(0, start)],
    // With a vertex twice, or one more in the middle of an edge.
    () => polygon.toSpliced(place, 0, polygon[place]),
    () =>
    {
      const [[x0, y0], [x1, y1]] = [polygon[place], polygon[(place + 1) % polygon.length]];

      return polygon.toSpliced(place + 1, 0, [(x0 + x1) / 2, (y0 + y1) / 2]);
    },
    () => (polygon.length > 3 ? polygon.toSpliced(place, 1) : polygon),
    () => polygon.with(place, other[0]),
    () => polygon.map(([x, y]) => [x + shift[0], y + shift[1]]),
    () => polygon.map(([x, y]) => [middle[0] + (x - middle[0]) * factor, middle[1] + (y - middle[1]) * factor]),
    // Mirrored at its own right side, so that both touch there.
    () => polygon.map(([x, y]) => [2 * Math.max(...xs) - x, y]),
    () => polygon.map(([x, y]) => [y, x]),
    () => [...polygon.slice(0, 2), ...other.slice(0, 1 + random.pickBelow(other.length))],
  ])();
};

export const pickPolygonPair = (random) =>
{
  const first = pickPolygon(random);
  const second = random.pickBelow(3) === 0 ? pickPolygon(random) : pickNeighbour(random, first);

  return random.pickBelow(2) === 0 ? [first, second] : [second, first];
};

export const polygonToBlob = (polygon, isLittleEndian) =>
{
  const blob = Buffer.alloc(BLOB_HEADER_BYTES + polygon.length * VERTEX_BYTES);
  blob.writeUInt32BE(polygon.length);
  blob[0] = isLittleEndian ? 1 : 0;
  polygon.flat().forEach((coordinate, i) =>
  {
    const offset = BLOB_HEADER_BYTES + (i * VERTEX_BYTES) / 2;
    isLittleEndian ? blob.writeFloatLE(coordinate, offset) : blob.writeFloatBE(coordinate, offset);
  });

  return blob;
};

// Each form a number has in JSON, those that are none, and those Geopoly alone takes.
const numberTexts = [
  ...['0', '-0', '-0.0', '1', '-1', '1.5', '-12.75', '0.1', '1e3', '1E+3', '1.5e-3', '-2e0', '0e0', '16777217'],
  ...['3.4028234663852886e38', '3.4028235677973366e38', '1e39', '-1e39', '1e400', '-1e400', '1e-45', '7e-46', '1e-400'],
  ...['123456789012345678901234567890', '0.123456789012345678901234567890', '1e99999999999999999999', '.5', '-0.5e0'],
];
const brokenNumberTexts = [
  ...['', ' ', '5.', '-.5', '01', '-01', '00', '+1', '-', '.', '..5', '1.2.3', '1e', '1e+', '1e5e5', '1.e5', '1e5.5'],
  ...['e5', 'E-3', 'e', '-e5', '--1', '0x1', 'Inf', 'NaN', 'null', '"1"', '[1]', '1a', '1 2', '1\v', '1\f'],
];

const toNumberText = (random, coordinate) =>
{
  if (!Number.isFinite(coordinate))
  {
    return random.pickFrom(numberTexts);
  }

  const forms = [
    () => `${coordinate}`.replace('e+', random.pickFrom(['e', 'e+', 'E'])),
    () => coordinate.toExponential(),
    () => coordinate.toFixed(3),
    () => coordinate.toPrecision(20),
  ];

  return random.pickFrom([forms[0], forms[0], ...forms])();
};

// The texts of the vertices, each of which has two numbers, and now and then more.
export const polygonToText = (random, polygon) =>
{
  const pickBlank = () => random.pickFrom(['', '', '', '', '', '', '', ' ', '\n', '\t', '\r ']);
  const wrap = (text) => `${pickBlank()}${text}${pickBlank()}`;
  const vertices = polygon.map((vertex) =>
  {
    const further = random.pickBelow(20) === 0 ? [random.pickFrom(numberTexts), '7'].slice(random.pickBelow(2)) : [];

    return `[${[...vertex.map((coordinate) => toNumberText(random, coordinate)), ...further].map(wrap).join(',')}]`;
  });

  return wrap(`[${[...vertices, vertices[0]].map(wrap).join(',')}]`);
};

// A closed text with one or two numbers of any form.
const pickTextWithOddNumbers = (random) =>
{
  const pickNumber = () => random.pickFrom(random.pickBelow(3) === 0 ? brokenNumberTexts : numberTexts);
  const opened = `[${random.pickFrom([pickNumber(), '1'])},${pickNumber()}`;
  const separator = random.pickFrom([',', '']);
  const end = random.pickFrom(['', ',', ',]', ' ]', ']']);

  return random.pickFrom([
    `[[0,0],${opened}],[4,4],[0,0]]`,
    `[${opened}],[1,0],[4,4],${opened}]]`,
    `[[0,0],[1,0],[4,4],[0,0]${separator}${opened}${end}`,
  ]);
};

const damageBytes = [...'[],.eE+-019 \n\0x'];

// The text with up to three characters taken out, put in, or changed.
const damageText = (random, text) =>
{
  return Array.from({ length: 1 + random.pickBelow(3) }).reduce((damaged) =>
  {
    const place = random.pickBelow(damaged.length + 1);
    const added = random.pickFrom(['', random.pickFrom(damageBytes), random.pickFrom(damageBytes)]);

    return damaged.slice(0, place) + added + damaged.slice(place + random.pickBelow(2));
  }, text);
};

export const pickPolygonText = (random, polygon) =>
{
  return random.pickFrom([
    ...[() => polygonToText(random, polygon), () => polygonToText(random, polygon)],
    () => pickTextWithOddNumbers(random),
    () => damageText(random, polygonToText(random, polygon)),
  ])();
};

const damageBlob = (random, blob) =>
{
  const header = random.pickFrom([
    ...[[2, 0, 0, 4], [0, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 2], [1, 0xff, 0xff, 0xff], [0xff, 0, 0, 3], [1, 0, 1, 3]],
  ]);
  const bits = random.pickBelow(blob.length - BLOB_HEADER_BYTES);

  return random.pickFrom([
    () => blob.subarray(0, random.pickBelow(blob.length)),
    () => Buffer.concat([blob, Buffer.alloc(1 + random.pickBelow(9))]),
    () => Buffer.concat([Buffer.from(header), blob.subarray(BLOB_HEADER_BYTES)]),
    () => Buffer.concat([blob.subarray(0, 3), Buffer.from([blob[3] + 1]), blob.subarray(4)]),
    // Any bits are coordinates, a NaN with a payload too.
    () => blob.map((byte, i) => (i === BLOB_HEADER_BYTES + bits ? random.pickBelow(256) : byte)),
    () => blob.map((byte, i) => (i > BLOB_HEADER_BYTES + bits ? 0xff : byte)),
  ])();
};

// The word of a polygon as a blob in one of the two orders of its bytes.
export const pickPolygonBlobWord = (random, polygon) =>
{
  return encodeBlob(polygonToBlob(polygon, random.pickBelow(3) > 0));
};

export const pickDamagedBlobWord = (random, polygon) =>
{
  return encodeBlob(Buffer.from(damageBlob(random, polygonToBlob(polygon, random.pickBelow(2) === 0))));
};
