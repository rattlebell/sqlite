import { pickPolygon, pickRectangleAt, polygonToBlob } from '../polygons.mjs';
import { isPicked, repeatByWeight } from '../random.mjs';

const SHAPE = '_shape';
// The polygons lie in a square of this width around the origin, so that the boxes of a full tree part well.
const SQUARE = 80;

// The columns a table can have beside its polygon: how it declares each, and its name.
const ownColumns = [
  ['name', 'name'],
  ['label TEXT COLLATE nocase', 'label'],
  ['"the rest" INT HIDDEN', '"the rest"'],
];

const noPolygons = ['NULL', "'junk'", "x'0100'", '5', "'[[0,0],[1,1],[0,0]]'"];

const pickPlace = (random) => [random.pickBelow(SQUARE) - SQUARE / 2, random.pickBelow(SQUARE) - SQUARE / 2];

const pickPlacedPolygon = (random) =>
{
  const [left, bottom] = pickPlace(random);

  return pickPolygon(random).map(([x, y]) => [x + left, y + bottom]);
};

// A rectangle that many polygons lie within.
const pickWindow = (random) => pickRectangleAt(random, pickPlace(random), SQUARE);

const searchedPolygons = repeatByWeight([[1, pickPlacedPolygon], [2, pickWindow]]);

// As a text or as a blob. JSON has no word for a coordinate that is infinite or a NaN.
const writePolygon = (random, polygon) =>
{
  const isText = isPicked(random, 2) && polygon.flat().every(Number.isFinite);

  return isText
    ? `'${JSON.stringify([...polygon, polygon[0]])}'`
    : `x'${polygonToBlob(polygon, isPicked(random, 2)).toString('hex')}'`;
};

const writeSearch = (random) =>
{
  const polygon = isPicked(random, 25)
    ? random.pickFrom(noPolygons)
    : writePolygon(random, random.pickFrom(searchedPolygons)(random));
  // The other way round the function looks at each row, and no tree is searched.
  const operands = isPicked(random, 6) ? [polygon, SHAPE] : [SHAPE, polygon];

  return `${random.pickFrom(['geopoly_overlap', 'geopoly_within'])}(${operands.join(', ')})`;
};

// A table of geopoly for table-statements.mjs.
export const buildPolygonTable = (random) =>
{
  const columns = ownColumns.slice(0, random.pickBelow(ownColumns.length + 1));

  return {
    creation: `CREATE VIRTUAL TABLE r USING geopoly(${columns.map(([declaration]) => declaration).join(', ')})`,
    dimensionCount: 2,
    idColumn: 'rowid',
    shapeColumns: [SHAPE],
    auxiliary: columns.map(([, name]) => name),
    // Always a polygon: a row without one fails the whole statement, whatever its clause says.
    writeShape: () => [writePolygon(random, pickPlacedPolygon(random))],
    writeShapeChange: () =>
    {
      const shape = isPicked(random, 12)
        ? random.pickFrom(noPolygons)
        : writePolygon(random, pickPlacedPolygon(random));

      return [[SHAPE, shape]];
    },
    writeShapeTerm: () => ({ call: writeSearch(random) }),
  };
};
