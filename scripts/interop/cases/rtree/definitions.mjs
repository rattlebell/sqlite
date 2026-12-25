import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement } from '../../planner/sessions.mjs';
import { isPicked, repeatByWeight } from '../../random.mjs';

// CREATE VIRTUAL TABLE with random arguments. Behind one that is taken the columns of the table are compared and the
// texts in the schema, and the table goes again.

const modules = ['rtree', 'rtree_i32', 'RTree'];
const names = ['id', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];

// What one argument makes of a name.
const forms = repeatByWeight([
  [30, (name) => name],
  [2, (name) => `"${name} ""q"""`],
  [2, (name) => `[${name} x]`],
  [1, (name) => `'${name}'`],
  [1, (name) => `\`${name}\``],
  [2, (name) => `${name} int`],
  [1, (name) => `${name} text DEFAULT (1, 2) check(3)`],
  [1, (name) => `/* a, b */ ${name}`],
  [1, (name) => `${name.toUpperCase()}`],
  [1, () => 'a'],
]);
const oddArguments = [
  '', '1', '+', '+ a', '"', 'a b c d', '=x', '+1', '-a', "x'00'", 'select', '.a', '+[b c] int', ' ',
];

const writeArgument = (random, name) =>
{
  return isPicked(random, 40) ? random.pickFrom(oddArguments) : random.pickFrom(forms)(name);
};

const writeCreation = (random) =>
{
  const coordinateCount = isPicked(random, 4) ? random.pickBelow(names.length) : 2 * (1 + random.pickBelow(5));
  const auxiliaryCount = isPicked(random, 2) ? random.pickBelow(4) : 0;
  const stored = names.slice(0, 1 + coordinateCount).map((name) => writeArgument(random, name));
  const auxiliary = Array.from({ length: auxiliaryCount }, (_, i) => `+${writeArgument(random, `x${i}`)}`);
  // An auxiliary column at another place.
  const others = isPicked(random, 20) ? ['late'] : [];

  return `CREATE VIRTUAL TABLE r USING ${random.pickFrom(modules)}(${[...stored, ...auxiliary, ...others].join(',')})`;
};

// The package parses every argument before it looks for a name that comes twice.
const adaptFailure = (sqliteFailure, packageFailure) =>
{
  const isParsedFirst =
    /^duplicate column name: /u.test(sqliteFailure.message) && / syntax error$/u.test(packageFailure?.message ?? '');

  return isParsedFirst ? packageFailure : sqliteFailure;
};

const compareCreation = async (session, creation) =>
{
  const created = await compareStatement(session, creation, { adaptFailure: adaptFailure });
  const behind = created.isTaken ? 'PRAGMA table_info(r); SELECT * FROM r; DROP TABLE r; ' : '';
  const read = await compareStatement(session, `${behind}SELECT name, sql FROM sqlite_schema`, { isPlanLeftOut: true });
  const differences = [...created.differences, ...read.differences.map((difference) => `${creation}\n${difference}`)];

  return { isTaken: created.isTaken, differences: differences, isLast: differences.length > 0 };
};

export const rtreeDefinitionCases = createSessionCases([
  {
    commandSet: 'rtree',
    name: 'definitions of a table',
    unit: 'database',
    databaseCount: 4,
    statementCount: 200,
    fewestTaken: 0.3,
    buildDatabase: () => ({ setup: [] }),
    openDatabase: async (session, { random }) => () => compareCreation(session, writeCreation(random)),
  },
]);
