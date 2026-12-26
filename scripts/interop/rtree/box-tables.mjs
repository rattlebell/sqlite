import { isPicked, repeatByWeight } from '../random.mjs';

const axes = ['x', 'y', 'z', 't', 'w'];
const auxiliaryNames = ['name', 'n', '"the rest"'];
const dimensionCounts = repeatByWeight([[3, 1], [6, 2], [2, 3], [1, 4], [2, 5]]);

const ends = [
  ["'5x'", '9.75'],
  ['NULL', 'NULL'],
  ["x'31'", '20'],
  ["'abc'", '3'],
  ['-1e300', '1e300'],
  ['-1e39', '0'],
  ['16777217', '16777219'],
  ['2147483647', '2147483649'],
  ['-9223372036854775808', '9223372036854775807'],
  ['0.1', '0.1'],
  // Refused, whatever the clause says.
  ['1', '0'],
];

const operators = repeatByWeight([[3, '<'], [3, '<='], [3, '>'], [3, '>='], [1, '='], [1, 'IS'], [1, '<>']]);
const otherValues = ['NULL', "'x'", "x'00'", "'12'", '1e300', '-1e300', '9223372036854775807', '16777217', '0.1'];

// The two ends of a box in one dimension. Most are near each other, so that the boxes of a full tree part well.
const buildEnds = (random) =>
{
  if (isPicked(random, 40))
  {
    return random.pickFrom(ends);
  }

  const start = random.pickBelow(2000) - 1000;

  return [`${start}`, `${start + random.pickBelow(400) / 8}`];
};

const writeNumber = (random) => `${random.pickBelow(2000) - 1000 + random.pickBelow(8) / 8}`;

// A table of rtree or rtree_i32 for table-statements.mjs.
export const buildBoxTable = (random) =>
{
  const module = random.pickFrom(['rtree', 'rtree', 'rtree_i32']);
  const dimensionCount = random.pickFrom(dimensionCounts);
  const coordinates = axes.slice(0, dimensionCount).flatMap((axis) => [`${axis}0`, `${axis}1`]);
  const auxiliary = isPicked(random, 2) ? auxiliaryNames.slice(0, 1 + random.pickBelow(3)) : [];
  const columns = ['id', ...coordinates, ...auxiliary.map((name) => `+${name}`)];

  return {
    creation: `CREATE VIRTUAL TABLE r USING ${module}(${columns.join(', ')})`,
    dimensionCount: dimensionCount,
    idColumn: 'id',
    shapeColumns: coordinates,
    auxiliary: auxiliary,
    writeShape: () => Array.from({ length: dimensionCount }, () => buildEnds(random)).flat(),
    writeShapeChange: () =>
    {
      const place = 2 * random.pickBelow(dimensionCount);
      const [low, high] = [coordinates[place], coordinates[place + 1]];
      const [start, end] = buildEnds(random);

      return random.pickFrom([
        [[low, start], [high, end]],
        [[low, start], [high, end]],
        [[low, '-1000']],
        [[high, '2000']],
      ]);
    },
    writeShapeTerm: () =>
    {
      const [column, operator] = [random.pickFrom(coordinates), random.pickFrom(operators)];

      return `${column} ${operator} ${isPicked(random, 8) ? random.pickFrom(otherValues) : writeNumber(random)}`;
    },
  };
};
