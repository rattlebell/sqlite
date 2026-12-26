import { buildEdgeValues, collations, encodeText, pickOperand } from '../values.mjs';
import { writeWord } from './expressions.mjs';
import { writeConflictClause } from './sql-parts.mjs';

// A table made from a seed: { name, keys, conflictTargets, columns, indexes, setup, isStrict, hasSamples }. keys holds
// each name by which a statement reaches the rowid or the first column of the key, in the order of which the rows
// stand. conflictTargets holds what ON CONFLICT names each unique key by. setup holds the statements by which sqlite3
// makes and fills it. hasSamples is whether plans over it go by the samples of its indexes. A column is { name, type,
// isRowid, isGenerated }, and an index of CREATE INDEX { name, values, filter, isUnique }, with what its key holds and
// which rows it has, or null for all.

const columnNames = ['a', 'b', 'c', '"d e"', 'f'];
const types = ['', '', 'INTEGER', 'INT', 'TEXT', 'VARCHAR(10)', 'REAL', 'NUMERIC', 'BLOB', 'ANY'];
const strictTypes = ['INTEGER', 'INT', 'TEXT', 'REAL', 'BLOB', 'ANY'];
const rowidNames = ['rowid', '_rowid_', 'oid'];

// What a column that comes later can have behind its type, each with the types it fits in a STRICT table.
const defaults = [
  { sql: 'DEFAULT 5', strictTypes: ['INTEGER', 'INT', 'ANY'] },
  { sql: 'DEFAULT -1.5', strictTypes: ['REAL', 'ANY'] },
  { sql: "DEFAULT '7' NOT NULL", strictTypes: ['TEXT', 'ANY'] },
  { sql: "DEFAULT x'31'", strictTypes: ['BLOB', 'ANY'] },
  { sql: 'DEFAULT NULL', strictTypes: strictTypes },
  { sql: '', strictTypes: strictTypes },
];

// Of a sound row none of them fails, so that every row can be read.
const generatedExpressions = [
  (column) => `${column} || 'x'`,
  (column) => `typeof(${column})`,
  (column) => `coalesce(${column}, 1) + 1`,
  (column) => `${column} IS NOT NULL`,
  (column) => column,
];

// A COLLATE for one of four, and an empty text for the others.
export const collate = (random) =>
{
  return random.pickBelow(4) === 0 ? ` COLLATE ${random.pickFrom(collations)}` : '';
};

const pickStoredValue = (random, encoding) =>
{
  const pick = random.pickFrom([
    () => 'null',
    () => `i:${random.pickBelow(5)}`,
    () => encodeText(random.pickFrom(['a', 'A', 'a ', 'b', '', '1', '1.0', 'é']), encoding),
    () => random.pickFrom(buildEdgeValues(encoding)),
    () => pickOperand(random, encoding),
  ]);

  return writeWord(pick(), encoding);
};

// A value that the column takes, unless a constraint refuses it.
export const writeStoredValue = (random, table, column, encoding) =>
{
  const value = pickStoredValue(random, encoding);

  if (column.isRowid)
  {
    return `${random.pickBelow(40) - 20}`;
  }

  // A STRICT table refuses a value of another type.
  return table.isStrict && column.type !== 'ANY' ? `CAST(${value} AS ${column.type})` : value;
};

const buildInsert = (random, table, encoding) =>
{
  const values = table.columns
    .filter((column) => !column.isGenerated)
    .map((column) => writeStoredValue(random, table, column, encoding));

  // A row that a constraint refuses is left out.
  return `INSERT OR IGNORE INTO ${table.name} VALUES(${values.join(', ')})`;
};

const buildInserts = (random, table, encoding) =>
{
  return Array.from({ length: random.pickBelow(table.mostRows) }, () => buildInsert(random, table, encoding));
};

const buildGeneratedColumn = (random, name, columns, isStrict) =>
{
  const source = random.pickFrom(columns).name;
  const type = isStrict ? 'ANY' : random.pickFrom(types);
  const storage = random.pickFrom(['', ' STORED']);
  const expression = random.pickFrom(generatedExpressions)(source);

  return { name: name, type: type, isGenerated: true, end: `${collate(random)} AS (${expression})${storage}` };
};

const buildCreation = (table, constraints, options) =>
{
  const columns = table.columns.map((column) => `${column.name} ${column.type}${column.end}`);

  return `CREATE TABLE ${table.name}(${[...columns, ...constraints].join(', ')})${options.join(', ')}`;
};

// Has rows that are older than their last column, whose DEFAULT stands for it.
const buildAddition = (random, table, encoding) =>
{
  if (random.pickBelow(2) === 0)
  {
    return { columns: table.columns, setup: [] };
  }

  const type = random.pickFrom(table.isStrict ? strictTypes : types);
  const fitting = defaults.filter((entry) => !table.isStrict || entry.strictTypes.includes(type));
  const column = { name: 'late', type: type, end: ` ${random.pickFrom(fitting).sql}${collate(random)}` };
  const columns = [...table.columns, column];

  return {
    columns: columns,
    setup: [
      `ALTER TABLE ${table.name} ADD COLUMN ${column.name} ${type}${column.end}`,
      ...buildInserts(random, { ...table, columns: columns }, encoding),
    ],
  };
};

const buildKey = (random, columns) =>
{
  const kind = random.pickFrom(['rowid', 'alias', 'without rowid']);

  if (kind === 'rowid')
  {
    return { columns: columns, keys: rowidNames, unique: ['rowid'], constraints: [], options: [] };
  }

  const place = random.pickBelow(columns.length);
  const { name } = columns[place];

  if (kind === 'alias')
  {
    const alias = { ...columns[place], type: 'INTEGER', isRowid: true, end: ' PRIMARY KEY' };

    return {
      columns: columns.with(place, alias),
      keys: [name, ...rowidNames],
      unique: [name],
      constraints: [],
      options: [],
    };
  }

  const others = columns.filter((column) => column.name !== name && random.pickBelow(2) === 0);
  const unique = [name, ...others.map((column) => column.name)];
  const terms = unique.map((term) => `${term}${collate(random)}${random.pickFrom(['', ' DESC'])}`);

  const constraint = `PRIMARY KEY(${terms.join(', ')})`;

  return { columns: columns, keys: [name], unique: unique, constraints: [constraint], options: ['WITHOUT ROWID'] };
};

const listConflictTargets = (key, columns, indexes) =>
{
  const uniqueColumns = columns.filter((column) => / UNIQUE\b/u.test(column.end));
  const uniqueIndexes = indexes.filter((index) => index.isUnique);

  return [
    `(${key.unique.join(', ')})`,
    ...uniqueColumns.map((column) => `(${column.name})`),
    ...uniqueIndexes.map(({ values, filter }) =>
      `(${values.toReversed().join(', ')})${filter === null ? '' : ` WHERE ${filter}`}`),
  ];
};

const writeColumnConstraint = (random, column) =>
{
  const clause = writeConflictClause(random, 3);

  if (column.isRowid)
  {
    return `${clause}${random.pickFrom(['', ' AUTOINCREMENT'])}`;
  }

  // A generated column takes no DEFAULT.
  const defaultTexts = column.isGenerated ? [''] : ['', ' DEFAULT 5', " DEFAULT ''"];

  return random.pickFrom([
    () => '',
    () => '',
    () => ` UNIQUE${clause}`,
    () => `${random.pickFrom(defaultTexts)} NOT NULL${clause}`,
    () => ` CHECK (${random.pickFrom(conditions)(column.name)})`,
  ])();
};

const conditions = [
  (column) => `typeof(${column}) <> 'blob'`,
  (column) => `${column} IS NOT 3`,
  (column) => `length(${column}) < 9`,
  (column) => `${column} IS NOT NULL`,
];

// A search could find the column in each of them, so SQLite looks at one the other way round where it stands so in a
// statement: exchangeSides in conditions.mjs.
const comparisons = [
  (column) => `${column} = 1`,
  (column) => `${column} > 1`,
  (column) => `2 >= ${column}`,
];

const filterConditions = [...conditions, ...comparisons, (column) => `(${column} = 1 OR ${column} > 2)`];

// One condition, or three of which two are nested to the left or to the right.
const writeIndexFilter = (random, { columns }) =>
{
  const [first, second, third] = Array.from({ length: 3 }, () =>
    random.pickFrom(filterConditions)(random.pickFrom(columns).name));

  return random.pickFrom([
    first,
    first,
    `${first} AND ${second} AND ${third}`,
    `${first} AND (${second} AND ${third})`,
  ]);
};

// What an index holds beside them: what SQLite simplifies, what stands in a mark, a comparison of rows, and JSON. In
// GROUP BY sqlite3 loses the collation that such a value names, as the README of sqlite_planner says, so it is BINARY.
const indexExpressions = [
  ...generatedExpressions,
  ...comparisons,
  (column) => `${column} = 1 OR 2 < ${column}`,
  (column) => `${column} OR 1`,
  (column) => `0 OR likely(${column})`,
  (column) => `NOT (${column} AND 0)`,
  (column) => `likely(${column})`,
  (column) => `typeof(${column}) COLLATE binary`,
  (column) => `(${column}, 1) < (2, 3)`,
  (column) => `json_quote(typeof(${column}))`,
];

// SQLite ends some queries over an index with a virtual column of the type ANY of a STRICT table by "internal query
// planner error", as the README of sqlite_planner says, so no index here has a generated column of such a table.
const writeIndexValue = (random, { columns, isStrict }) =>
{
  const { name } = random.pickFrom(columns.filter((column) => !(isStrict && column.isGenerated)));

  return random.pickBelow(3) === 0 ? `(${random.pickFrom(indexExpressions)(name)})` : name;
};

const buildIndex = (random, table, name) =>
{
  const values = Array.from({ length: 1 + random.pickBelow(3) }, () => writeIndexValue(random, table));
  const terms = values.map((value) => `${value}${collate(random)}${random.pickFrom(['', ' DESC'])}`);
  const filter = random.pickBelow(3) === 0 ? writeIndexFilter(random, table) : null;
  const isUnique = random.pickBelow(3) === 0;
  const written = `CREATE ${isUnique ? 'UNIQUE ' : ''}INDEX ${name} ON ${table.name}(${terms.join(', ')})`;

  return {
    name: name,
    values: values,
    filter: filter,
    isUnique: isUnique,
    sql: filter === null ? written : `${written} WHERE ${filter}`,
  };
};

const buildIndexes = (random, table, count, prefix = 'i') =>
{
  return Array.from({ length: count }, (_, i) => buildIndex(random, table, `${prefix}${i}`));
};

// The same with constraints, and with further indexes.
export const buildConstrainedTable = (random, encoding) =>
{
  return buildTable(random, encoding, {
    ...plainParts,
    constrain: (columns) => constrainColumns(random, columns),
    buildIndexes: (table) => buildIndexes(random, table, random.pickBelow(3)),
  });
};

const noStatistics = { setup: [], analysis: [] };

// The counts as ANALYZE writes them for an index, though of rows that nobody has: how many there are, and how many of
// them are alike in the first columns of the key.
const writeStatistics = (random, { name, values }) =>
{
  const counts = values.reduce(
    (known) => [...known, 1 + random.pickBelow(known.at(-1))],
    [random.pickFrom([1, 3, 20, 100, 2000, 1000000])],
  );
  const words = random.pickFrom([[], [], [], [], ['unordered'], ['noskipscan'], [`sz=${1 + random.pickBelow(400)}`]]);

  return `UPDATE sqlite_stat1 SET stat = '${[...counts, ...words].join(' ')}' WHERE idx = '${name}'`;
};

// What makes the statistics of a database: { setup, analysis }, where setup is for sqlite3 alone, and analysis for each
// side over its own copy.
const buildStatistics = (random, tables) =>
{
  const indexes = tables.flatMap((table) => table.indexes);
  const invented = indexes.filter(() => random.pickBelow(3) > 0).map((index) => writeStatistics(random, index));
  const limit = `PRAGMA analysis_limit = ${random.pickFrom([1, 2, 5, 10])}`;

  return random.pickFrom([
    noStatistics,
    { setup: ['ANALYZE', ...invented], analysis: [] },
    { setup: [], analysis: ['ANALYZE'] },
    // Without the invented ones, whose sz= the connection of sqlite3 would keep behind its own ANALYZE.
    { setup: ['ANALYZE'], analysis: [limit, 'ANALYZE'] },
  ]);
};

// Writes one of the rows many times, as far as the constraints allow, so that some values are frequent.
const repeatRow = (random, { name, columns }) =>
{
  const written = columns.filter((column) => !column.isRowid && !column.isGenerated).map((column) => column.name);

  if (written.length === 0)
  {
    return [];
  }

  const count = random.pickFrom([2, 5, 20, 100]);
  const row = `(SELECT * FROM ${name} LIMIT 1 OFFSET ${random.pickBelow(10)})`;

  return [
    `WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < ${count}) ` +
      `INSERT OR IGNORE INTO ${name}(${written.join(', ')}) SELECT ${written.join(', ')} FROM n, ${row}`,
  ];
};

// What nobody but a damaged file or another program leaves in the table of the samples.
const sampleDamages = [
  (random) => `UPDATE sqlite_stat4 SET sample = substr(sample, 1, ${random.pickBelow(12)}) WHERE rowid % 3 = 0`,
  (random) => `UPDATE sqlite_stat4 SET neq = '${random.pickBelow(500)}'`,
  () => 'UPDATE sqlite_stat4 SET nlt = ndlt, neq = nlt WHERE rowid % 2 = 0',
  () => "UPDATE sqlite_stat4 SET ndlt = '18446744073709551615 ' || ndlt WHERE rowid % 4 = 0",
  () => 'DELETE FROM sqlite_stat4 WHERE rowid % 2 = 0',
  () => 'DELETE FROM sqlite_stat1',
];

// What makes the samples of a database: { setup, analysis } as of buildStatistics. An ANALYZE of the sampling sqlite3
// writes them, which the package never does, so analysis is empty. Up to repeatedCount rows of each table stand there
// many times.
const buildSamples = (random, tables, repeatedCount = 2) =>
{
  const repeated = tables.flatMap((table) =>
    Array.from({ length: random.pickBelow(repeatedCount + 1) }, () => repeatRow(random, table)).flat());
  const indexes = tables.flatMap((table) => table.indexes).filter(() => random.pickBelow(3) === 0);
  const invented = indexes.map((index) => writeStatistics(random, index));
  const kind = random.pickBelow(8);
  const changed = kind === 0 ? [random.pickFrom(sampleDamages)(random)] : [];

  return { setup: [...repeated, 'ANALYZE', ...(kind === 1 ? invented : changed)], analysis: [] };
};

const buildSearchedTable = (random, encoding, buildStatisticsOf) =>
{
  return buildTable(random, encoding, {
    ...plainParts,
    mostRows: 40,
    buildIndexes: (table) => buildIndexes(random, table, 1 + random.pickBelow(3)),
    buildStatistics: (table) => buildStatisticsOf(random, [table]),
  });
};

// The same with one to three indexes, more rows, and in three of four tables with statistics.
export const buildIndexedTable = (random, encoding) => buildSearchedTable(random, encoding, buildStatistics);

// The same with samples in every table.
export const buildSampledTable = (random, encoding) =>
{
  return { ...buildSearchedTable(random, encoding, buildSamples), hasSamples: true };
};

const constrainColumns = (random, columns) =>
{
  return columns.map((column) => ({ ...column, end: `${column.end}${writeColumnConstraint(random, column)}` }));
};

// How many rows a table has at most, less one, by the number of sources that a join has at most, so that the rows of a
// join without a condition stay few.
const mostRowsOfJoined = { 2: 24, 3: 12, 4: 7, 5: 5, 6: 4 };

const buildJoinedTable = (random, encoding, { name, sourceCount }) =>
{
  const isConstrained = random.pickBelow(2) === 0;

  return buildTable(random, encoding, {
    ...plainParts,
    names: [name],
    mostRows: mostRowsOfJoined[sourceCount],
    constrain: (columns) => (isConstrained ? constrainColumns(random, columns) : columns),
    buildIndexes: (table) => buildIndexes(random, table, random.pickBelow(4), `${name}i`),
  });
};

const buildTablesOfJoin = (random, encoding, buildStatisticsOf) =>
{
  const sourceCount = random.pickFrom([2, 2, 2, 3, 3, 3, 4, 4, 5, 6]);
  const tables = Array.from({ length: Math.min(sourceCount, 2 + random.pickBelow(3)) }, (_, i) =>
    buildJoinedTable(random, encoding, { name: `t${i + 1}`, sourceCount: sourceCount }));
  const statistics = buildStatisticsOf(random, tables);

  return {
    tables: tables,
    sourceCount: sourceCount,
    setup: [...tables.flatMap((table) => table.setup), ...statistics.setup],
    analysis: statistics.analysis,
  };
};

// Tables that are joined: { tables, sourceCount, setup, analysis }, with how many sources a join over them has at most.
export const buildJoinedTables = (random, encoding) => buildTablesOfJoin(random, encoding, buildStatistics);

// The same with samples in every table, and no row more, so that the joins stay small.
export const buildSampledJoinedTables = (random, encoding) =>
{
  const joined = buildTablesOfJoin(random, encoding, (_, tables) => buildSamples(random, tables, 0));

  return { ...joined, tables: joined.tables.map((table) => ({ ...table, hasSamples: true })) };
};

const plainParts = {
  names: ['t', '"t 1"'],
  mostRows: 12,
  constrain: (columns) => columns,
  buildIndexes: () => [],
  buildStatistics: () => noStatistics,
};

export const buildTable = (random, encoding, parts = plainParts) =>
{
  const { constrain } = parts;
  const isStrict = random.pickBelow(4) === 0;
  const stored = columnNames.slice(0, 2 + random.pickBelow(3)).map((name) =>
    ({ name: name, type: random.pickFrom(isStrict ? strictTypes : types), end: collate(random) }));
  const key = buildKey(random, stored);
  const generated = random.pickBelow(3) === 0
    ? [buildGeneratedColumn(random, columnNames[stored.length], key.columns, isStrict)]
    : [];
  const columns = constrain([...key.columns, ...generated]);
  const { mostRows } = parts;
  const table = { name: random.pickFrom(parts.names), isStrict: isStrict, columns: columns, mostRows: mostRows };
  const options = [...key.options, ...(isStrict ? ['STRICT'] : [])];
  const creation = buildCreation(table, key.constraints, options);
  const indexes = parts.buildIndexes(table);
  const inserts = buildInserts(random, table, encoding);
  const addition = buildAddition(random, table, encoding);
  const statistics = parts.buildStatistics({ name: table.name, columns: addition.columns, indexes: indexes });

  return {
    name: table.name,
    keys: key.keys,
    conflictTargets: listConflictTargets(key, columns, indexes),
    columns: addition.columns,
    indexes: indexes,
    isStrict: isStrict,
    hasSamples: false,
    setup: [creation, ...indexes.map((index) => index.sql), ...inserts, ...addition.setup, ...statistics.setup],
    analysis: statistics.analysis,
  };
};
