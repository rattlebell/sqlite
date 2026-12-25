import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { writeUpserts } from './upserts.mjs';

// Schemas made from a seed, whose tables have triggers and foreign keys between them, and statements that change their
// rows. A schema is { tables, views, setup, showsChanges }. A table is { name, isKeyless, hasAlias, keys, reads }:
// hasAlias tells whether a is the rowid, keys holds each list of columns that a foreign key can point to, and reads the
// query of all of its rows. A view has the same but reads: only an INSERT goes into it.
//
// Left out until the planner plans them: queries within an expression, compound queries, and whatever reads a view.

// How many rows a connection changes before its triggers rest.
const MOST_CHANGES = 2000;

const columnNames = ['a', 'b', 'c', 'd'];
const types = ['', '', 'INTEGER', 'INT', 'TEXT', 'REAL', 'NUMERIC'];
const values = ['NULL', '0', '1', '1', '2', '2', '3', '3', '4', '5', "'1'", "'2'", "'a'", "'A'", '1.0', '1.5'];
const actions = ['NO ACTION', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'CASCADE', 'CASCADE', 'CASCADE'];
const conflictActions = ['ABORT', 'ROLLBACK', 'FAIL', 'IGNORE', 'IGNORE', 'REPLACE', 'REPLACE', 'REPLACE'];
const events = ['INSERT', 'UPDATE', 'DELETE'];

// Some of a list, and never none.
const pickSome = (random, list) =>
{
  const some = list.filter(() => isPicked(random, 2));

  return some.length === 0 ? [random.pickFrom(list)] : some;
};

const writeClause = (random, outOf) =>
{
  return maybe(random, outOf, () => ` ON CONFLICT ${random.pickFrom(conflictActions)}`);
};

const writeColumnEnd = (random, name) =>
{
  return [
    maybe(random, 3, () => ` DEFAULT ${random.pickFrom(['1', '2', '9'])}`),
    maybe(random, 6, () => ` NOT NULL${writeClause(random, 3)}`),
    maybe(random, 8, () => ` CHECK (${name} IS NOT 4)`),
    maybe(random, 8, () => ' COLLATE NOCASE'),
  ].join('');
};

// The key of a table: how its columns end, what stands behind them, and which columns it finds.
const buildKey = (random) =>
{
  const clause = writeClause(random, 4);

  return random.pickFrom([
    () => ({ alias: ` PRIMARY KEY${clause}${maybe(random, 3, () => ' AUTOINCREMENT')}`, keys: [['a']] }),
    () => ({ alias: ` PRIMARY KEY${clause}`, keys: [['a']] }),
    () => ({ constraint: `PRIMARY KEY (a)${clause}`, keys: [['a']] }),
    () => ({ constraint: `PRIMARY KEY (b, a)${clause}`, keys: [['b', 'a']] }),
    () => ({ constraint: `PRIMARY KEY (a)${clause}`, options: ' WITHOUT ROWID', keys: [['a']] }),
    () => ({ constraint: `PRIMARY KEY (a, b)${clause}`, options: ' WITHOUT ROWID', keys: [['a', 'b']] }),
  ])();
};

const buildTable = (random, name) =>
{
  const key = buildKey(random);
  const isUnique = isPicked(random, 2);
  const clause = writeClause(random, 4);
  const hasAlias = key.alias !== undefined;

  return {
    name: name,
    isKeyless: key.options !== undefined,
    hasAlias: hasAlias,
    keys: [...key.keys, ...(isUnique ? [['b']] : [])],
    definitions: [
      ...columnNames.map((column) => (hasAlias && column === 'a'
        ? `a INTEGER${key.alias}`
        : `${column} ${random.pickFrom(types)}${writeColumnEnd(random, column)}`)),
      ...(key.constraint === undefined ? [] : [key.constraint]),
      ...(isUnique ? [`UNIQUE (b)${clause}`] : []),
    ],
    options: key.options ?? '',
    reads: `SELECT ${key.options === undefined ? 'rowid, ' : ''}* FROM ${name}`,
  };
};

// No column is of type REAL: the package gives a trigger an integer there as it is, which its README names.
const buildView = (random, { name, tables }) =>
{
  const results = columnNames.map((column) => random.pickFrom([
    `${column} || ''`, `${column} + 0`, `CAST(${column} AS TEXT)`, `CAST(${column} AS INTEGER)`,
  ]));

  return {
    name: name,
    isKeyless: true,
    hasAlias: false,
    keys: [],
    creation: `CREATE VIEW ${name}(${columnNames.join(', ')}) AS SELECT ${results.join(', ')} FROM ${
      random.pickFrom(tables).name}`,
  };
};

const pickParent = (random, tables) =>
{
  const parent = random.pickFrom(tables);

  return { name: parent.name, columns: random.pickFrom(parent.keys) };
};

// A parent that is not there, or that has no such key.
const pickFaultyParent = (random, tables) =>
{
  return random.pickFrom([{ name: 'missing', columns: ['a'] }, { name: random.pickFrom(tables).name, columns: ['c'] }]);
};

const writeForeignKey = (random, parent) =>
{
  const first = random.pickFrom(columnNames);
  const child = parent.columns.length === 1
    ? [first]
    : [first, random.pickFrom(columnNames.filter((column) => column !== first))];

  return [
    `FOREIGN KEY (${child.join(', ')}) REFERENCES ${parent.name}(${parent.columns.join(', ')})`,
    maybe(random, 2, () => ` ON DELETE ${random.pickFrom(actions)}`),
    maybe(random, 2, () => ` ON UPDATE ${random.pickFrom(actions)}`),
    random.pickFrom(['', '', ' DEFERRABLE INITIALLY DEFERRED', ' DEFERRABLE INITIALLY IMMEDIATE']),
  ].join('');
};

// What a statement can name: the values of OLD and NEW within a trigger, and those of the counters.
const writeGiven = (random, given) =>
{
  return given.length > 0 && !isPicked(random, 3) ? random.pickFrom(given) : random.pickFrom(values);
};

const writeCondition = (random, given, names = columnNames) =>
{
  const column = random.pickFrom(names);
  const value = writeGiven(random, given);

  return random.pickFrom([
    `${column} = ${value}`,
    `${column} IS ${value}`,
    `${column} > ${value}`,
    `${column} IS NOT ${value}`,
    `${names[0]} = ${value}`,
  ]);
};

const writeWhere = (random, given, names = columnNames) =>
{
  return isPicked(random, 5) ? '' : ` WHERE ${writeCondition(random, given, names)}`;
};

// What a query reads: { from, names }, one table, or two that are joined.
const buildSource = (random, { tables, given }) =>
{
  const [first, second] = [random.pickFrom(tables), random.pickFrom(tables)];

  if (isPicked(random, 2))
  {
    return { from: first.name, names: columnNames };
  }

  const names = ['s', 'o'].flatMap((alias) => columnNames.map((column) => `${alias}.${column}`));
  const equality = `o.${random.pickFrom(columnNames)} = s.${random.pickFrom(columnNames)}`;
  const condition = maybe(random, 3, () => ` AND ${writeCondition(random, given, names)}`);
  const join = random.pickFrom([' JOIN ', ' CROSS JOIN ', ' LEFT JOIN ', ' LEFT JOIN ']);

  return { from: `${first.name} AS s${join}${second.name} AS o ON ${equality}${condition}`, names: names };
};

const writeAlternative = (random) =>
{
  return maybe(random, 2, () => ` OR ${random.pickFrom(conflictActions)}`);
};

const writeKeyValue = (random, table, column, given) =>
{
  // The rowid takes nothing but an integer, which is what most of the values are not.
  return table.hasAlias && column === 'a' && !isPicked(random, 6)
    ? random.pickFrom(['NULL', '1', '2', '3', '4', '5'])
    : writeGiven(random, given);
};

const writeInsert = (random, { tables, views, given }) =>
{
  const table = random.pickFrom([...tables, ...views]);
  const into = `INSERT${writeAlternative(random)} INTO ${table.name}`;
  const columns = isPicked(random, 4) ? pickSome(random, columnNames) : columnNames;
  const names = `(${columns.join(', ')})`;
  const upserts = views.includes(table) ? '' : maybe(random, 3, () => writeUpsertsOf(random, table, given));

  if (isPicked(random, 5))
  {
    const source = buildSource(random, { tables: tables, given: given });
    const results = columns.map((column) => (isPicked(random, 3)
      ? writeGiven(random, given)
      : random.pickFrom(source.names.filter((name) => name.endsWith(column)))));
    const where = writeWhere(random, given, source.names);

    return `${into}${names} SELECT ${results.join(', ')} FROM ${source.from}${where} LIMIT 3${upserts}`;
  }

  // Rows that are not constant are a compound query.
  const isConstant = given.length === 0;
  const rows = Array.from({ length: isConstant ? 1 + random.pickBelow(3) : 1 }, () =>
    `(${columns.map((column) => writeKeyValue(random, table, column, given)).join(', ')})`);

  return `${into}${names} VALUES ${rows.join(', ')}${upserts}`;
};

const writeUpsertsOf = (random, table, given) =>
{
  const known = [...given, ...columnNames.map((column) => `excluded.${column}`)];

  return writeUpserts(random, {
    targets: table.keys.map((columns) => `(${columns.join(', ')})`),
    writeAssignments: () => writeAssignments(random, table, known),
    writeFilter: () => maybe(random, 3, () => ` WHERE ${writeCondition(random, known)}`),
  });
};

// names holds what the statement calls the columns of the table by.
const writeAssignment = (random, table, given, names) =>
{
  const place = random.pickBelow(columnNames.length);
  const column = columnNames[place];

  return `${column} = ${random.pickFrom([
    () => writeKeyValue(random, table, column, given),
    () => writeKeyValue(random, table, column, given),
    () => `${names[place]} + 1`,
    () => random.pickFrom(names),
  ])()}`;
};

const writeAssignments = (random, table, given, names = columnNames) =>
{
  return Array.from({ length: 1 + random.pickBelow(2) }, () => writeAssignment(random, table, given, names)).join(', ');
};

const writeUpdate = (random, { tables, given }) =>
{
  const table = random.pickFrom(tables);
  const assignments = writeAssignments(random, table, given);

  return `UPDATE${writeAlternative(random)} ${table.name} SET ${assignments}${writeWhere(random, given)}`;
};

// Two of the tables, or one that is joined to itself.
const writeUpdateFrom = (random, { tables }) =>
{
  const table = random.pickFrom(tables);
  const [updated, joined] = [table.name, 'o'].map((source) => columnNames.map((column) => `${source}.${column}`));
  const update = `UPDATE${writeAlternative(random)} ${table.name}`;
  const assignments = writeAssignments(random, table, joined, updated);
  const link = `${random.pickFrom(joined)} = ${random.pickFrom(updated)}`;
  const condition = maybe(random, 3, () => ` AND ${writeCondition(random, [], [...updated, ...joined])}`);

  return `${update} SET ${assignments} FROM ${random.pickFrom(tables).name} AS o WHERE ${link}${condition}`;
};

const writeDelete = (random, { tables, given }) =>
{
  return `DELETE FROM ${random.pickFrom(tables).name} WHERE ${writeCondition(random, given)}`;
};

const writeRaise = (random, { given }) =>
{
  const message = random.pickFrom(["'raised'", `'raised by ' || ${given[0]}`, `${given[0]}`, 'NULL']);
  const raise = random.pickFrom([
    'RAISE(IGNORE)', 'RAISE(IGNORE)', 'RAISE(IGNORE)',
    ...['ABORT', 'FAIL', 'ROLLBACK'].map((action) => `RAISE(${action}, ${message})`),
  ]);

  return `SELECT ${raise} WHERE ${random.pickFrom(given)} IS ${random.pickFrom(values)}`;
};

const steps = repeatByWeight([[4, writeInsert], [3, writeUpdate], [2, writeDelete], [2, writeRaise]]);

// A trigger of table, which is a view for INSTEAD OF. tables and views are what its steps change.
const writeTrigger = (random, { table, time, event, tables, views, name, showsChanges }) =>
{
  const rows = [...(event === 'INSERT' ? [] : ['old']), ...(event === 'DELETE' ? [] : ['new'])];
  const names = table.isKeyless ? columnNames : [...columnNames, 'rowid'];
  const given = rows.flatMap((row) => names.map((column) => `${row}.${column}`));
  const counters = ['total_changes()', 'last_insert_rowid()', ...(showsChanges ? ['changes()'] : [])];
  const of = event === 'UPDATE' ? maybe(random, 3, () => ` OF ${pickSome(random, columnNames).join(', ')}`) : '';
  const target = { tables: tables, views: views, given: given };
  const notes = isPicked(random, 2)
    ? [`INSERT INTO log(what, a, b) VALUES ('${name}', ${random.pickFrom(given)}, ${random.pickFrom(counters)})`]
    : [];
  const body = Array.from({ length: 1 + random.pickBelow(3) }, () => random.pickFrom(steps)(random, target));
  const conditions = [
    ...(isPicked(random, 2)
      ? [`${random.pickFrom(given)} ${random.pickFrom(['IS NOT', '>', '='])} ${random.pickFrom([...values, ...given])}`]
      : []),
    // Triggers that set each other off come to an end by this.
    ...(body.every((step) => step.startsWith('SELECT')) ? [] : [`total_changes() < ${MOST_CHANGES}`]),
  ];
  const when = conditions.length === 0 ? '' : ` WHEN ${conditions.join(' AND ')}`;

  return `CREATE TRIGGER ${name} ${time} ${event}${of} ON ${table.name}${when} BEGIN ${
    [...notes, ...body].map((step) => `${step}; `).join('')}END`;
};

const writeTableTrigger = (random, { tables, views, name, showsChanges }) => writeTrigger(random, {
  table: random.pickFrom(tables),
  time: random.pickFrom(['BEFORE', 'AFTER']),
  event: random.pickFrom(events),
  tables: tables,
  views: views,
  name: name,
  showsChanges: showsChanges,
});

// Its steps change no view. A view that sets itself off changes no row, so that no count of them would end it.
const writeViewTrigger = (random, { view, tables, name, showsChanges }) => writeTrigger(random, {
  table: view,
  time: 'INSTEAD OF',
  event: 'INSERT',
  tables: tables,
  views: [],
  name: name,
  showsChanges: showsChanges,
});

// Rows that no value makes fail, since the rowid takes an integer alone. One that a constraint refuses is left out.
const writeFirstRows = (random, table) =>
{
  const rows = Array.from({ length: 5 }, (_, i) =>
    `(${[i, ...columnNames.slice(1).map(() => random.pickFrom(values))].join(', ')})`);

  return `INSERT OR IGNORE INTO ${table.name} VALUES ${rows.join(', ')}`;
};

export const buildProgramSchema = (random) =>
{
  const tables = Array.from({ length: 2 + random.pickBelow(3) }, (_, i) => buildTable(random, `t${i}`));
  // EXPLAIN QUERY PLAN sets changes() back in sqlite3, so that a schema shows either the one or the other.
  const showsChanges = isPicked(random, 4);
  // One key at most is faulty: of several faults SQLite names the last one that it meets, and the binder the first one.
  const faulty = isPicked(random, 6) ? random.pickFrom(tables) : null;
  const creations = tables.map((table) =>
  {
    const parents = [
      ...Array.from({ length: random.pickBelow(3) }, () => pickParent(random, tables)),
      ...(table === faulty ? [pickFaultyParent(random, tables)] : []),
    ];
    const keys = parents.map((parent) => writeForeignKey(random, parent));

    return `CREATE TABLE ${table.name}(${[...table.definitions, ...keys].join(', ')})${table.options}`;
  });

  const views = isPicked(random, 2) ? [buildView(random, { name: 'v', tables: tables })] : [];

  return {
    tables: tables,
    views: views,
    showsChanges: showsChanges,
    setup: [
      ...creations,
      ...views.map((view) => view.creation),
      'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b)',
      // Made in any case, so that every schema has the table of the sequences.
      'CREATE TABLE numbered(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      ...tables.map((table) => writeFirstRows(random, table)),
      ...Array.from({ length: random.pickBelow(6) }, (_, i) =>
        writeTableTrigger(random, { tables: tables, views: views, name: `r${i}`, showsChanges: showsChanges })),
      ...views.flatMap((view) => Array.from({ length: 1 + random.pickBelow(3) }, (_, i) =>
        writeViewTrigger(random, { view: view, tables: tables, name: `i${i}`, showsChanges: showsChanges }))),
    ],
  };
};

const settings = [
  'BEGIN', 'BEGIN', 'BEGIN', 'COMMIT', 'COMMIT', 'COMMIT', 'ROLLBACK',
  'SAVEPOINT s', 'RELEASE s', 'ROLLBACK TO s',
  'PRAGMA defer_foreign_keys = 1', 'PRAGMA recursive_triggers = 1', 'PRAGMA recursive_triggers = 0',
  'PRAGMA foreign_keys = 1', 'PRAGMA foreign_keys = 1', 'PRAGMA foreign_keys = 0', 'DELETE FROM log',
];

// Within a trigger SQLite reads what stands behind the FROM of an UPDATE as a query, which the package does not plan
// there yet.
const changes = [writeInsert, writeInsert, writeInsert, writeUpdate, writeUpdate, writeUpdateFrom, writeDelete];

const writeReturning = (random) =>
{
  const returned = pickSome(random, [...columnNames, 'total_changes()', 'last_insert_rowid()']);

  return ` RETURNING ${random.pickFrom(['*', returned.join(', ')])}`;
};

export const buildProgramStatement = (random, { tables, views }) =>
{
  if (isPicked(random, 4))
  {
    return random.pickFrom(settings);
  }

  const change = random.pickFrom(changes)(random, { tables: tables, views: views, given: [] });

  return `${change}${maybe(random, 3, () => writeReturning(random))}`;
};
