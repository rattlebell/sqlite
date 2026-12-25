import { buildAggregateCall, buildCall, createFunctionCases, toCall } from '../../functions.mjs';
import {
  pickDamagedBlobWord, pickPolygon, pickPolygonBlobWord, pickPolygonPair, pickPolygonText,
} from '../../polygons.mjs';
import { buildEdgeValues, encodeReal, encodeText, pickOperand } from '../../values.mjs';

const unaryNames = [
  ...['geopoly_area', 'geopoly_blob', 'geopoly_json', 'geopoly_svg', 'geopoly_bbox', 'geopoly_ccw'],
];
const relationNames = ['geopoly_overlap', 'geopoly_within'];

// Mostly a blob, since a text rounds no coordinate and says no more of what a function computes.
const pickPolygonWord = (random, encoding, polygon) =>
{
  return random.pickFrom([
    ...Array.from({ length: 6 }, () => () => pickPolygonBlobWord(random, polygon)),
    ...Array.from({ length: 3 }, () => () => encodeText(pickPolygonText(random, polygon), encoding)),
    () => pickDamagedBlobWord(random, polygon),
  ])();
};

const pickNumberWord = (random, encoding) =>
{
  const numbers = [
    ...[0, -0, 1, -1, 0.5, 2, 3, 1.5, 1e10, 1e39, -1e39, 1e300, Infinity, -Infinity, Math.cos(1), Math.sin(1)],
  ];

  const plainPicks = [
    () => `i:${random.pickBelow(7) - 2}`,
    () => encodeReal(random.pickFrom(numbers)),
    () => encodeReal(random.pickBelow(2 ** 32) / 2 ** 30),
  ];
  const oddPicks = [() => pickOperand(random, encoding), () => 'null'];

  return random.pickFrom(random.pickBelow(8) === 0 ? oddPicks : plainPicks)();
};

// A point at a vertex, on the middle of an edge, a little beside that, or anywhere near.
const pickPointWords = (random, encoding, polygon) =>
{
  const place = random.pickBelow(polygon.length);
  const [[x0, y0], [x1, y1]] = [polygon[place], polygon[(place + 1) % polygon.length]].map((vertex) =>
  {
    return vertex.map(Math.fround);
  });
  const beside = random.pickFrom([0, 1, 1e-7, -1e-7]);
  const points = [[x0, y0], [(x0 + x1) / 2, (y0 + y1) / 2 + beside], [(x0 + x1) / 2 + beside, y1], [x0, y1 + 1]];

  return random.pickBelow(3) === 0
    ? [pickNumberWord(random, encoding), pickNumberWord(random, encoding)]
    : random.pickFrom(points).map((number) => encodeReal(Number.isNaN(number) ? 0 : number));
};

const pickRegularCall = (random, encoding) =>
{
  const radius = random.pickFrom([1, 0.1, 5, 1e-50, 1e38, 1e39, 9.9e299, 1e300, 0, -1]);
  const sides = random.pickFrom([2, 3, 4, 5, 6, 7, 8, 12, 60, 360, 999, 1000, 1001, 2 ** 40, -5]);

  return [
    ...['geopoly_regular', pickNumberWord(random, encoding), pickNumberWord(random, encoding)],
    random.pickFrom([encodeReal(radius), encodeReal(radius), pickNumberWord(random, encoding)]),
    random.pickFrom([`i:${sides}`, `i:${sides}`, `i:${sides}`, pickNumberWord(random, encoding)]),
  ];
};

const attributes = ['', 'class="a"', "style='fill:none'", 'é', 'a\0b', '\0', ' '];

export const pickGeopolyCall = (random, encoding) =>
{
  const polygon = pickPolygon(random);
  const word = pickPolygonWord(random, encoding, polygon);
  const pickAttributeWord = () => random.pickFrom([
    encodeText(random.pickFrom(attributes), encoding),
    pickNumberWord(random, encoding),
  ]);

  return toCall(random.pickFrom([
    ...unaryNames.map((name) => () => [name, word]),
    () => ['geopoly_svg', word, ...Array.from({ length: 1 + random.pickBelow(4) }, pickAttributeWord)],
    () => ['geopoly_xform', word, ...Array.from({ length: 6 }, () => pickNumberWord(random, encoding))],
    () => ['geopoly_xform', word, ...Array.from({ length: 6 }, () => pickNumberWord(random, encoding))],
    () => ['geopoly_contains_point', word, ...pickPointWords(random, encoding, polygon)],
    () => ['geopoly_contains_point', word, ...pickPointWords(random, encoding, polygon)],
    () => pickRegularCall(random, encoding),
  ])());
};

export const pickRelationCall = (random, encoding) =>
{
  const areBlobs = random.pickBelow(20) > 0;
  const words = pickPolygonPair(random).map((polygon) =>
  {
    return areBlobs ? pickPolygonBlobWord(random, polygon) : pickPolygonWord(random, encoding, polygon);
  });

  return toCall([random.pickFrom([relationNames[0], ...relationNames]), ...words]);
};

export const pickTextCall = (random, encoding) =>
{
  const text = pickPolygonText(random, pickPolygon(random).slice(0, 6));

  return toCall([random.pickFrom(['geopoly_blob', 'geopoly_blob', 'geopoly_json']), encodeText(text, encoding)]);
};

export const buildGroupQuestion = (random, encoding) =>
{
  const rows = Array.from({ length: random.pickFrom([0, 1, 1, 2, 3, 5, 8]) }, () =>
  {
    return [random.pickBelow(8) === 0 ? 'null' : pickPolygonWord(random, encoding, pickPolygon(random))];
  });

  return buildAggregateCall({ name: 'geopoly_group_bbox', argumentCount: 1, rows: rows });
};

// Each function over values that are no polygons, and in each place of a call beside a polygon.
const buildEdgeQuestions = (random, encoding) =>
{
  const square = encodeText('[[0,0],[2,0],[2,2],[0,2],[0,0]]', encoding);

  const calls = buildEdgeValues(encoding).flatMap((word) => [
    ...unaryNames.map((name) => [name, word]),
    ...relationNames.flatMap((name) => [[name, square, word], [name, word, square]]),
    ['geopoly_svg', square, word],
    ['geopoly_contains_point', square, word, 'i:1'],
    ['geopoly_contains_point', square, 'i:1', word],
    ['geopoly_xform', square, ...['i:1', 'i:0', 'i:0', 'i:1', 'i:0', 'i:0'].with(random.pickBelow(6), word)],
    ['geopoly_regular', ...['i:1', 'i:2', 'i:3', 'i:4'].with(random.pickBelow(4), word)],
  ]);

  return [['geopoly_svg'], ...calls].map((call) => buildCall(toCall(call)));
};

export const buildTopic = (name, count, pickQuestion) =>
{
  return {
    name: `Geopoly, ${name}`,
    buildQuestions: (random, encoding) => Array.from({ length: count }, () => pickQuestion(random, encoding)),
  };
};

export const geopolyFunctionCases = createFunctionCases(83000, [
  buildTopic('relations of polygons', 16000, (random, encoding) => buildCall(pickRelationCall(random, encoding))),
  buildTopic('functions of a polygon', 12000, (random, encoding) => buildCall(pickGeopolyCall(random, encoding))),
  buildTopic('polygons as texts', 12000, (random, encoding) => buildCall(pickTextCall(random, encoding))),
  buildTopic('bounds of a group', 3000, buildGroupQuestion),
  { name: 'Geopoly, edge values', buildQuestions: buildEdgeQuestions },
]);
