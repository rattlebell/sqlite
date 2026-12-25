import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { buildSchemaChange } from '../schema/changes.mjs';
import { newNames, writeName } from '../schema/writing.mjs';

// Statements of a session that creates, fills, changes, and drops objects. An object is { database, type, name,
// tableName, columns }, the columns by their names. Most faults come by themselves: a name that is taken, a UNIQUE
// that the rows break, a column that something else names. Some values are long, and some tables get many rows, so
// that their trees take several pages.

const mostRows = [4, 4, 90];
const MOST_COPIED_ROWS = 60;
const MOST_LONG_WORDS = 2000;

const firstColumnEnds = [
  '', '', ' UNIQUE', ' INTEGER PRIMARY KEY', ' INTEGER PRIMARY KEY AUTOINCREMENT', ' TEXT PRIMARY KEY',
];
const columnEnds = [
  '', '', ' TEXT', ' INT', ' REAL', ' UNIQUE', ' TEXT COLLATE nocase UNIQUE', ' DEFAULT 5', " NOT NULL DEFAULT 'd'",
  ' CHECK (b IS NOT 3)', ' AS (a || 1)', ' AS (a) STORED UNIQUE', ' CONSTRAINT c1 CHECK (b IS NOT 4)',
  ' CONSTRAINT "c 2" NOT NULL DEFAULT 6', ' REFERENCES a', ' REFERENCES n1(a) ON DELETE CASCADE',
  ' DEFAULT 1 REFERENCES T(a) ON DELETE SET DEFAULT ON UPDATE CASCADE', ' REFERENCES b DEFERRABLE INITIALLY DEFERRED',
];
const values = [
  'NULL', 'NULL', '0', '1', '2', '3', '4', '-1', '2.5', "'x'", "'X'", "'y'", "'10'", "x'01'", 'zeroblob(400)',
  'hex(zeroblob(3000))',
];

const writeSource = (random, { database, name }) =>
{
  return `${database}.${writeName(random, name)}`;
};

const writeColumn = (random, table) =>
{
  return writeName(random, random.pickFrom(table.columns));
};

// The schema then takes several pages, and so can its row.
const writeLongComment = (random) =>
{
  return maybe(random, 30, () => ` /* ${'long '.repeat(random.pickBelow(MOST_LONG_WORDS))}*/`);
};

const buildTable = (random) =>
{
  const names = ['a', 'b', '"c d"', 'e'].slice(0, 2 + random.pickBelow(3));
  const columns = names.map((name, i) => `${name}${random.pickFrom(i === 0 ? firstColumnEnds : columnEnds)}`);
  const constraint = maybe(random, 4, () => ', UNIQUE (b, a)');
  const option = random.pickFrom(['', '', '', ' WITHOUT ROWID', ' STRICT']);
  const place = random.pickFrom(['TABLE ', 'TABLE ', 'TABLE ', 'TEMP TABLE ', 'TABLE IF NOT EXISTS ']);
  const name = random.pickFrom(newNames);

  return `CREATE ${place}${name}(${columns.join(', ')}${constraint}${writeLongComment(random)})${option}`;
};

// The planner uses no index yet, neither for a search nor in place of the table. So NOT INDEXED and the + before a
// column keep sqlite3 from it too, here and below.
const buildTableOfQuery = (random, table) =>
{
  const results = random.pickFrom(['*', writeColumn(random, table), `1 AS one, ${writeColumn(random, table)}`]);
  const filter = maybe(random, 2, () => ` WHERE +${writeColumn(random, table)} IS NOT NULL`);
  const created = `${random.pickFrom(['TABLE', 'TABLE', 'TEMP TABLE'])} ${random.pickFrom(newNames)}`;

  return `CREATE ${created} AS SELECT ${results} FROM ${writeSource(random, table)} NOT INDEXED${filter}`;
};

const buildIndex = (random, table) =>
{
  const terms = Array.from({ length: 1 + random.pickBelow(2) }, () =>
    `${writeColumn(random, table)}${random.pickFrom(['', '', ' COLLATE nocase', ' DESC'])}`);
  const filter = maybe(random, 4, () => ` WHERE ${writeColumn(random, table)} IS NOT NULL`);
  const name = `${table.database}.${random.pickFrom(newNames)}`;
  const start = random.pickFrom(['CREATE INDEX', 'CREATE UNIQUE INDEX']);

  return `${start} ${name} ON ${writeName(random, table.name)}(${terms.join(', ')})${filter}`;
};

const buildInsert = (random, table) =>
{
  const columns = table.columns.filter(() => random.pickBelow(4) > 0);
  const value = () => random.pickFrom([...values, ...Array(values.length).fill(String(random.pickBelow(1000)))]);
  const row = () => `(${columns.map(value).join(', ')})`;
  const rows = Array.from({ length: 1 + random.pickBelow(random.pickFrom(mostRows)) }, row);
  const verb = random.pickFrom(['INSERT', 'INSERT OR IGNORE', 'INSERT OR IGNORE', 'REPLACE']);
  const target = `${verb} INTO ${writeSource(random, table)}`;

  return columns.length === 0
    ? `${target} DEFAULT VALUES`
    : `${target}(${columns.map((name) => writeName(random, name)).join(', ')}) VALUES ${rows.join(', ')}`;
};

// The rows of a table once more in the same table. A column that is left out gets its default, such as a new rowid.
const buildCopy = (random, table) =>
{
  const columns = table.columns.filter(() => random.pickBelow(3) > 0);
  const names = (columns.length === 0 ? table.columns : columns).map((name) => writeName(random, name)).join(', ');
  const source = writeSource(random, table);
  const query =`SELECT ${names} FROM ${source} NOT INDEXED LIMIT ${MOST_COPIED_ROWS}`;

  return `INSERT OR IGNORE INTO ${source}(${names}) ${query}`;
};

const buildFilter = (random, table) =>
{
  return isPicked(random, 4) ? '' :` WHERE +${writeColumn(random, table)} IS ${random.pickFrom(values)}`;
};

const buildUpdate = (random, table) =>
{
  const assignment = `${writeColumn(random, table)} = ${random.pickFrom(values)}`;

  return `UPDATE ${writeSource(random, table)} NOT INDEXED SET ${assignment}${buildFilter(random, table)}`;
};

const buildDelete = (random, table) =>
{
  return `DELETE FROM ${writeSource(random, table)} NOT INDEXED${buildFilter(random, table)}`;
};

// No statement changes the index of a constraint, so most of these are passed over.
const buildChange = (random, objects) =>
{
  const picked = objects.filter(({ name }) => !name.startsWith('sqlite_autoindex') || isPicked(random, 10));

  return buildSchemaChange(random, picked);
};

const buildReindex = (random, objects) =>
{
  const object = random.pickFrom(objects);

  return random.pickFrom([
    'REINDEX',
    'REINDEX nocase',
    `REINDEX ${writeSource(random, object)}`,
    `REINDEX ${writeName(random, object.name)}`,
  ]);
};

const buildTransactionStep = (random, isInTransaction) =>
{
  return isInTransaction
    ? random.pickFrom(['COMMIT', 'COMMIT', 'ROLLBACK', 'SAVEPOINT s', 'SAVEPOINT s', 'ROLLBACK TO s', 'RELEASE s'])
    : random.pickFrom(['BEGIN', 'BEGIN', 'BEGIN IMMEDIATE', 'COMMIT']);
};

// Each needs a table whose rows can be written.
const tableStatements = repeatByWeight([
  [6, buildInsert],
  [4, buildCopy],
  [2, buildUpdate],
  [2, buildDelete],
  [4, buildIndex],
  [2, buildTableOfQuery],
]);

const statements = repeatByWeight([
  [3, (random) => buildTable(random)],
  [2, (random, { isInTransaction }) => buildTransactionStep(random, isInTransaction)],
  [1, (random, { objects }) => buildReindex(random, objects)],
  [1, (random) => random.pickFrom(['VACUUM', 'VACUUM', 'VACUUM', 'VACUUM main', 'VACUUM temp'])],
  [8, (random, { objects }) => buildChange(random, objects)],
  [8, (random, { writtenTables }) => random.pickFrom(tableStatements)(random, random.pickFrom(writtenTables))],
]);

// The tables of SQLite itself hold what it makes of them.
const isWritten = ({ type, name, columns }) =>
{
  return type === 'table' && columns[0] !== '' && !name.startsWith('sqlite_');
};

// Whether a statement makes a trigger that sqlite3 itself would not come to an end with: a second one, since each step
// of the two can set off the other for every row of a table, or one that adds a row for each row of a table, which can
// double the table with each row of an INSERT.
const makesSlowTrigger = (statement, objects) =>
{
  const isTrigger = /^create\b.*\bbegin\b/isu.test(statement);

  return isTrigger && (objects.some(({ type }) => type === 'trigger') || /insert into[^;]*select/iu.test(statement));
};

// The next statement of a session over these objects.
export const buildSessionStatement = (random, { objects, isInTransaction }) =>
{
  const writtenTables = objects.filter(isWritten);

  if (writtenTables.length === 0)
  {
    return buildTable(random);
  }

  const state = { objects: objects, writtenTables: writtenTables, isInTransaction: isInTransaction };
  const statement = random.pickFrom(statements)(random, state);

  return makesSlowTrigger(statement, objects)
    ? buildSessionStatement(random, { objects: objects, isInTransaction: isInTransaction })
    : statement;
};
