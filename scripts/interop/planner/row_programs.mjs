import { repeatByWeight } from '../random.mjs';

// Schemas made from a seed, whose tables have triggers and foreign keys between them, and statements that change their
// rows. A schema is { tables, setup, showsChanges, pointsByRowid }. A table is { name, columns, isKeyless, hasAlias,
// searched, keys, reads }: hasAlias tells whether a is the rowid, searched holds each column that an index or a key of
// the table finds, keys each list of columns that a foreign key can point to, and reads the query of all of its rows.
//
// Left out until the planner looks rows up by an index: a bare name of a searched column in a condition, and a foreign
// key of such columns in the child, whose rows an action then takes in the order of the index.
// Left out until the planner plans them: queries within an expression, compound queries, joins, upserts, and views.

// How many rows a connection changes before its triggers rest.
const MOST_CHANGES = 2000;

const columnNames =['a', 'b', 'c', 'd'];
const types = ['', '', 'INTEGER', 'INT', 'TEXT', 'REAL', 'NUMERIC'];
const values = ['NULL', '0', '1', '1', '2', '2', '3', '3', '4', '5', "'1'", "'2'", "'a'", "'A'", '1.0', '1.5'];
const actions = ['NO ACTION', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'CASCADE', 'CASCADE', 'CASCADE'];
const conflictActions = ['ABORT', 'ROLLBACK', 'FAIL', 'IGNORE', 'IGNORE', 'REPLACE', 'REPLACE', 'REPLACE'];
const events = ['INSERT', 'UPDATE', 'DELETE'];

const isPicked = (random, outOf) =>
{
  return random.pickBelow(outOf) === 0;
};

const maybe = (random, outOf, text) =>
{
  return isPicked(random, outOf) ? text() : '';
};

// Some of a list, and never none.
const pickSome = (random, list) =>
{
  const some = list.filter(() => isPicked(random, 2));

  return some.length === 0 ? [random.pickFrom(list)] : some;
};

const writeColumnEnd = (random, name) =>
{
  const clause = () => maybe(random, 3, () => ` ON CONFLICT ${random.pickFrom(conflictActions)}`);

  return [
    maybe(random, 3, () => ` DEFAULT ${random.pickFrom(['1', '2', '9'])}`),
    maybe(random, 6, () => ` NOT NULL${clause()}`),
    maybe(random, 8, () => ` CHECK (${name} IS NOT 4)`),
    maybe(random, 8, () => ' COLLATE NOCASE'),
  ].join('');
};

// The key of a table: how its columns end, what stands behind them, and which columns it finds.
const buildKey = (random) =>
{
  const clause = maybe(random, 4, () => ` ON CONFLICT ${random.pickFrom(conflictActions)}`);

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
  // Left out until the planner scans an index: a second one of a table WITHOUT ROWID, which SQLite scans in its place.
  const isUnique = key.options === undefined && !key.keys[0].includes('b') && isPicked(random, 2);
  const clause = maybe(random, 4, () => ` ON CONFLICT ${random.pickFrom(conflictActions)}`);
  const hasAlias = key.alias !== undefined;
  const keys = [...key.keys, ...(isUnique ? [['b']] : [])];

  return {
    name: name,
    columns: columnNames,
    isKeyless: key.options !== undefined,
    hasAlias: hasAlias,
    searched: keys.flat(),
    keys: keys,
    definitions: [
      ...columnNames.map((column) => (hasAlias && column === 'a'
        ? `a INTEGER${key.alias}`
        : `${column} ${random.pickFrom(types)}${writeColumnEnd(random, column)}`)),
      ...(key.constraint === undefined ? [] : [key.constraint]),
      ...(isUnique ? [`UNIQUE (b)${clause}`] : []),
    ],
    options: key.options ?? '',
    reads: `SELECT ${key.options === undefined ? 'rowid, ' : ''}* FROM ${name} NOT INDEXED`,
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

const writeForeignKey = (random, table, parent) =>
{
  const free = columnNames.filter((column) => !table.searched.includes(column));
  // SQLite would look for a rowid in the smallest index of the table.
  const canPointByRowid = table.hasAlias && table.keys.length === 1;
  const child = parent.columns.length === 1
    ? [random.pickFrom(canPointByRowid && isPicked(random, 4) ? ['a'] : free)]
    : random.pickFrom([free.slice(0, 2), free.slice(-2).toReversed()]);

  return [
    `FOREIGN KEY (${child.join(', ')}) REFERENCES ${parent.name}(${parent.columns.join(', ')})`,
    maybe(random, 1, () => ` ON DELETE ${random.pickFrom(actions)}`),
    maybe(random, 1, () => ` ON UPDATE ${random.pickFrom(actions)}`),
    random.pickFrom(['', '', ' DEFERRABLE INITIALLY DEFERRED', ' DEFERRABLE INITIALLY IMMEDIATE']),
  ].join('');
};

const writeName = (table, column) =>
{
  return table.searched.includes(column) ? `+${column}` : column;
};

// What a statement can name: the values of OLD and NEW within a trigger, and those of the counters.
const writeGiven = (random, given) =>
{
  return given.length > 0 && !isPicked(random, 3) ? random.pickFrom(given) : random.pickFrom(values);
};

const writeCondition = (random, table, given) =>
{
  const column = random.pickFrom(columnNames);
  const value = writeGiven(random, given);

  return random.pickFrom([
    () => `${writeName(table, column)} = ${value}`,
    () => `${writeName(table, column)} IS ${value}`,
    () => `${writeName(table, column)} > ${value}`,
    () => `${writeName(table, column)} IS NOT ${value}`,
    () => (table.hasAlias ? `a = ${value}` : `+a = ${value}`),
  ])();
};

const writeWhere = (random, table, given) =>
{
  return isPicked(random, 5) ? '' : ` WHERE ${writeCondition(random, table, given)}`;
};

const writeClause = (random) =>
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

const writeInsert = (random, { tables, table = random.pickFrom(tables), given }) =>
{
  const into = `INSERT${writeClause(random)} INTO ${table.name}`;
  const columns = isPicked(random, 4) ? pickSome(random, columnNames) : columnNames;
  const names = `(${columns.join(', ')})`;

  if (isPicked(random, 5))
  {
    const source = random.pickFrom(tables);
    const results = columns.map((column) => (isPicked(random, 3) ? writeGiven(random, given) : column));

    const where = writeWhere(random, source, given);

    return `${into}${names} SELECT ${results.join(', ')} FROM ${source.name} NOT INDEXED${where} LIMIT 3`;
  }

  // Rows that are not constant are a compound query.
  const isConstant = given.length === 0;
  const rows = Array.from({ length: isConstant ? 1 + random.pickBelow(3) : 1 }, () =>
    `(${columns.map((column) => writeKeyValue(random, table, column, given)).join(', ')})`);

  return `${into}${names} VALUES ${rows.join(', ')}`;
};

const writeAssignment = (random, table, given) =>
{
  const column = random.pickFrom(columnNames);

  return `${column} = ${random.pickFrom([
    () => writeKeyValue(random, table, column, given),
    () => writeKeyValue(random, table, column, given),
    () => `${column} + 1`,
    () => random.pickFrom(columnNames),
  ])()}`;
};

const writeUpdate = (random, { tables, table = random.pickFrom(tables), given }) =>
{
  const assignments = Array.from({ length: 1 + random.pickBelow(2) }, () => writeAssignment(random, table, given));
  const where = writeWhere(random, table, given);

  return `UPDATE${writeClause(random)} ${table.name} SET ${assignments.join(', ')}${where}`;
};

const writeDelete = (random, { tables, table = random.pickFrom(tables), given }) =>
{
  return `DELETE FROM ${table.name} WHERE ${writeCondition(random, table, given)}`;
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

const buildTrigger = (random, { tables, name, showsChanges }) =>
{
  const table = random.pickFrom(tables);
  const event = random.pickFrom(events);
  const rows = [...(event === 'INSERT' ? [] : ['old']), ...(event === 'DELETE' ? [] : ['new'])];
  const names = table.isKeyless ? columnNames : [...columnNames, 'rowid'];
  const given = rows.flatMap((row) => names.map((column) => `${row}.${column}`));
  const counters = ['total_changes()', 'last_insert_rowid()', ...(showsChanges ? ['changes()'] : [])];
  const of = event === 'UPDATE' ? maybe(random, 3, () => ` OF ${pickSome(random, columnNames).join(', ')}`) : '';
  const target = { tables: tables, given: given };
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

  return `CREATE TRIGGER ${name} ${random.pickFrom(['BEFORE', 'AFTER'])} ${event}${of} ON ${table.name}${when} BEGIN ${
    [...notes, ...body].map((step) => `${step}; `).join('')}END`;
};

// Rows that no value makes fail, since the rowid takes an integer alone. One that a constraint refuses is left out.
const writeFirstRows = (random, table) =>
{
  const rows = Array.from({ length: 5 }, (_, i) =>
    `(${[i, ...columnNames.slice(1).map(() => random.pickFrom(values))].join(', ')})`);

  return `INSERT OR IGNORE INTO ${table.name} VALUES ${rows.join(', ')}`;
};

export const buildProgramSchema =(random) =>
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
    const keys = parents.map((parent) => writeForeignKey(random, table, parent));

    return `CREATE TABLE ${table.name}(${[...table.definitions, ...keys].join(', ')})${table.options}`;
  });

  return {
    tables: tables,
    showsChanges: showsChanges,
    // No foreign key begins at a but where that is the rowid. SQLite can search such a child by IN, which is not
    // planned yet, so its plan is another one.
    pointsByRowid: creations.some((creation) => creation.includes('FOREIGN KEY (a)')),
    setup: [
      ...creations,
      'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b)',
      // Made in any case, so that every schema has the table of the sequences.
      'CREATE TABLE numbered(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      ...tables.map((table) => writeFirstRows(random, table)),
      ...Array.from({ length: random.pickBelow(6) }, (_, i) =>
        buildTrigger(random, { tables: tables, name: `r${i}`, showsChanges: showsChanges })),
    ],
  };
};

const settings = [
  'BEGIN', 'BEGIN', 'BEGIN', 'COMMIT', 'COMMIT', 'COMMIT', 'ROLLBACK',
  'SAVEPOINT s', 'RELEASE s', 'ROLLBACK TO s',
  'PRAGMA defer_foreign_keys = 1', 'PRAGMA recursive_triggers = 1', 'PRAGMA recursive_triggers = 0',
  'PRAGMA foreign_keys = 1', 'PRAGMA foreign_keys = 1', 'PRAGMA foreign_keys = 0', 'DELETE FROM log',
];

const changes = [writeInsert, writeInsert, writeInsert, writeUpdate, writeUpdate, writeDelete];

export const buildProgramStatement = (random, { tables }) =>
{
  return isPicked(random, 4)
    ? random.pickFrom(settings)
    : random.pickFrom(changes)(random, { tables: tables, given: [] });
};
