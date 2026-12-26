import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareReadBehind, compareStatement } from '../../planner/sessions.mjs';
import { isPicked, repeatByWeight } from '../../random.mjs';

// CREATE VIRTUAL TABLE with random arguments. Behind one that is taken the columns of the table are compared, the index
// of its key, and the texts in the schema, and the table goes again. It has the name x, as in the text by which the
// module of SQLite declares it: sqlite3 gives the index that name, and the package the one of the table.

const modules = ['rtree', 'rtree_i32', 'RTree'];
const names = ['id', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];

// What one argument makes of a name, for every module.
const nameForms = [
  [30, (name) => name],
  [2, (name) => `"${name} ""q"""`],
  [2, (name) => `[${name} x]`],
  [1, (name) => `'${name}'`],
  [1, (name) => `\`${name}\``],
  [2, (name) => `${name} int`],
  [1, (name) => `/* a, b */ ${name}`],
  [1, (name) => `${name.toUpperCase()}`],
  [1, () => 'a'],
];
const boxForms = repeatByWeight([...nameForms, [1, (name) => `${name} text DEFAULT (1, 2) check(3)`]]);
// A column of geopoly is one as in a CREATE TABLE.
const polygonForms = repeatByWeight([
  ...nameForms,
  [3, (name) => `${name} TEXT COLLATE nocase`],
  [1, (name) => `${name} COLLATE nothing`],
  [2, (name) => `${name} INT HIDDEN`],
  [1, (name) => `${name} hidden int`],
  [2, (name) => `${name} INT NOT NULL DEFAULT 5`],
  [1, (name) => `${name} DEFAULT (1 + 2)`],
  [1, (name) => `${name} DEFAULT (${name})`],
  [1, (name) => `${name} VARCHAR(10, 2) UNIQUE check(${name} > 1)`],
  [1, (name) => `${name} INTEGER PRIMARY KEY`],
  [1, (name) => `${name} TEXT PRIMARY KEY DESC`],
  [1, (name) => `PRIMARY KEY(${name}, _shape)`],
  [1, (name) => `CHECK(${name} IS NOT NULL)`],
  [1, (name) => `UNIQUE(${name})`],
  [1, (name) => `${name} AS (1)`],
  [1, () => '_shape'],
]);
const oddArguments = [
  '', '1', '+', '+ a', '"', 'a b c d', '=x', '+1', '-a', "x'00'", 'select', '.a', '+[b c] int', ' ',
];

const writeArgument = (random, forms, name) =>
{
  return isPicked(random, 40) ? random.pickFrom(oddArguments) : random.pickFrom(forms)(name);
};

const writeBoxCreation = (random) =>
{
  const coordinateCount = isPicked(random, 4) ? random.pickBelow(names.length) : 2 * (1 + random.pickBelow(5));
  const auxiliaryCount = isPicked(random, 2) ? random.pickBelow(4) : 0;
  const stored = names.slice(0, 1 + coordinateCount).map((name) => writeArgument(random, boxForms, name));
  const auxiliary = Array.from({ length: auxiliaryCount }, (_, i) => `+${writeArgument(random, boxForms, `x${i}`)}`);
  // An auxiliary column at another place.
  const others = isPicked(random, 20) ? ['late'] : [];

  return `CREATE VIRTUAL TABLE x USING ${random.pickFrom(modules)}(${[...stored, ...auxiliary, ...others].join(',')})`;
};

const writePolygonCreation = (random) =>
{
  const columns = names.slice(0, random.pickBelow(6)).map((name) => writeArgument(random, polygonForms, name));

  return `CREATE VIRTUAL TABLE x USING ${random.pickFrom(['geopoly', 'GeoPoly'])}(${columns.join(',')})`;
};

const ofMeaning = /^(?:duplicate column name|no such column): |^default value of |has more than one primary key$/u;
const ofReading = / syntax error$|^virtual tables cannot use computed columns$/u;

// The package reads every argument before it looks at what they say, and sqlite3 looks as it reads.
const adaptFailure = (sqliteFailure, packageFailure) =>
{
  const isReadFirst = ofMeaning.test(sqliteFailure.message) && ofReading.test(packageFailure?.message ?? '');

  return isReadFirst ? packageFailure : sqliteFailure;
};

const compareCreation = async (session, creation) =>
{
  const created = await compareStatement(session, creation, { adaptFailure: adaptFailure });
  const behind = created.isTaken
    ? 'PRAGMA table_xinfo(x); PRAGMA index_list(x); SELECT * FROM x; DROP TABLE x; '
    : '';

  return compareReadBehind(session, {
    statement: creation,
    compared: created,
    read: `${behind}SELECT name, sql FROM sqlite_schema`,
    isPlanLeftOut: true,
  });
};

const createKind = (name, write) => ({
  name: name,
  unit: 'database',
  databaseCount: 4,
  statementCount: 200,
  fewestTaken: 0.3,
  buildDatabase: () => ({ setup: [] }),
  openDatabase: async (session, { random }) => () => compareCreation(session, write(random)),
});

export const rtreeDefinitionCases = createSessionCases({
  commandSet: 'rtree',
  firstSeed: 0,
  kinds: [
    createKind('definitions of a table', writeBoxCreation),
    createKind('definitions of a table of polygons', writePolygonCreation),
  ],
});
