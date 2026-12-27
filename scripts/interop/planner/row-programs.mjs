import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { writeAlternative, writeConflictClause } from './sql-parts.mjs';
import { writeUpserts } from './upserts.mjs';

// Schemas made from a seed, whose tables have triggers and foreign keys between them, and statements that change their
// rows. A schema is { tables, views, setup, showsChanges }. A table is { name, isKeyless, hasAlias, keys, reads }:
// hasAlias tells whether a is the rowid, keys holds each list of columns that a foreign key can point to, and reads the
// query of all of its rows. A view has the same but reads.
//
// What a part of a statement can name beside its own columns is known, { given, read }: given holds the values of the
// rows around it, such as those of OLD and NEW, and read the tables and views that its queries are over.

// How many rows a connection changes before its triggers rest.
const MOST_CHANGES = 500;

const columnNames = ['a', 'b', 'c', 'd'];
const types = ['', '', 'INTEGER', 'INT', 'TEXT', 'REAL', 'NUMERIC'];
const values = ['NULL', '0', '1', '1', '2', '2', '3', '3', '4', '5', "'1'", "'2'", "'a'", "'A'", '1.0', '1.5'];
const actions = ['NO ACTION', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'CASCADE', 'CASCADE', 'CASCADE'];
const events = ['INSERT', 'UPDATE', 'DELETE'];

// Some of a list, and never none.
const pickSome = (random, list) =>
{
  const some = list.filter(() => isPicked(random, 2));

  return some.length === 0 ? [random.pickFrom(list)] : some;
};

const writeColumnEnd = (random, name) =>
{
  return [
    maybe(random, 3, () => ` DEFAULT ${random.pickFrom(['1', '2', '9'])}`),
    maybe(random, 6, () => ` NOT NULL${writeConflictClause(random, 3)}`),
    maybe(random, 8, () => ` CHECK (${name} IS NOT 4)`),
    maybe(random, 8, () => ' COLLATE NOCASE'),
  ].join('');
};

// The key of a table: how its columns end, what stands behind them, and which columns it finds.
const buildKey = (random) =>
{
  const clause = writeConflictClause(random, 4);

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
  const clause = writeConflictClause(random, 4);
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

const buildView = (random, { name, tables }) =>
{
  const results = columnNames.map((column) => random.pickFrom([
    column, `${column} || ''`, `${column} + 0`,
    ...['TEXT', 'INTEGER', 'REAL'].map((type) => `CAST(${column} AS ${type})`),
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

const qualifyNames = (alias) => columnNames.map((column) => `${alias}.${column}`);

// The rows of one table or view, under an alias that no statement has, with a condition over what is known.
const writeRowsBehind = (random, { given, read }) =>
{
  // Few queries hold further ones, so that each comes to an end.
  const inner = { given: given, read: isPicked(random, 4) ? read : [] };

  return `FROM ${random.pickFrom(read).name} AS q${writeWhere(random, inner, qualifyNames('q'))}`;
};

const writeSubquery = (random, known) =>
{
  const column = `q.${random.pickFrom(columnNames)}`;
  const result = random.pickFrom([column, 'count(*)', `max(${column})`, `min(${column})`, `total(${column})`]);

  return `(SELECT ${result} ${writeRowsBehind(random, known)})`;
};

const writeGiven = (random, known) =>
{
  const { given, read } = known;

  if (read.length > 0 && isPicked(random, 10))
  {
    return writeSubquery(random, known);
  }

  return given.length > 0 && !isPicked(random, 3) ? random.pickFrom(given) : random.pickFrom(values);
};

const writeCondition = (random, known, names = columnNames) =>
{
  const column = random.pickFrom(names);

  if (known.read.length > 0 && isPicked(random, 8))
  {
    const other = random.pickFrom(names);

    return random.pickFrom([
      () => `${column} IN (SELECT q.${random.pickFrom(columnNames)} ${writeRowsBehind(random, known)})`,
      () => `${column} NOT IN (SELECT q.${random.pickFrom(columnNames)} ${writeRowsBehind(random, known)})`,
      () => `(${column}, ${other}) IN (SELECT q.a, q.b ${writeRowsBehind(random, known)})`,
      () => `EXISTS (SELECT 1 ${writeRowsBehind(random, known)})`,
      () => `NOT EXISTS (SELECT 1 ${writeRowsBehind(random, known)})`,
    ])();
  }

  const value = writeGiven(random, known);

  return random.pickFrom([
    `${column} = ${value}`,
    `${column} IS ${value}`,
    `${column} > ${value}`,
    `${column} IS NOT ${value}`,
    `${names[0]} = ${value}`,
  ]);
};

const writeWhere = (random, known, names = columnNames) =>
{
  return isPicked(random, 5) ? '' : ` WHERE ${writeCondition(random, known, names)}`;
};

// known, with the row of a table that the statement changes, for the queries within it.
const besideRow = (known, table) => ({ ...known, given: [...known.given, ...qualifyNames(table.name)] });

const joinWords = [' JOIN ', ' CROSS JOIN ', ' LEFT JOIN ', ' LEFT JOIN '];

// Two tables or views that are joined, as buildSource gives them.
const buildJoin = (random, known) =>
{
  const [first, second] = [random.pickFrom(known.read), random.pickFrom(known.read)];
  const names = ['s', 'o'].flatMap(qualifyNames);
  const equality = `o.${random.pickFrom(columnNames)} = s.${random.pickFrom(columnNames)}`;
  const condition = maybe(random, 3, () => ` AND ${writeCondition(random, known, names)}`);

  return {
    from: `${first.name} AS s${random.pickFrom(joinWords)}${second.name} AS o ON ${equality}${condition}`,
    names: names,
  };
};

// What a query reads: { from, names }, one table or view, or where canJoin two that are joined.
const buildSource = (random, known, { canJoin }) =>
{
  return canJoin && isPicked(random, 2)
    ? buildJoin(random, known)
    : { from: random.pickFrom(known.read).name, names: columnNames };
};

// What stands behind the FROM of an UPDATE, whose names have an alias in front in any case.
const buildJoinedSource = (random, known) =>
{
  const { name } = random.pickFrom(known.read);
  const nameSource = (from) => ({ from: `${from} AS o`, names: qualifyNames('o') });
  const where = () => writeWhere(random, known);

  return random.pickFrom([
    () => nameSource(name),
    () => nameSource(name),
    () => buildJoin(random, known),
    () => nameSource(`(SELECT * FROM ${name}${where()})`),
    () => nameSource(`(SELECT * FROM ${name}${where()} ORDER BY ${random.pickFrom(columnNames)}, a LIMIT 3)`),
    () => nameSource(`(SELECT a, max(b) AS b, count(*) AS c, min(d) AS d FROM ${name}${where()} GROUP BY a)`),
    () => nameSource(`(SELECT a, b, c, d FROM ${name}${where()} UNION SELECT 1, 2, 3, ${writeGiven(random, known)})`),
    () => nameSource(`(WITH w AS (SELECT * FROM ${name}${where()}) SELECT * FROM w)`),
  ])();
};

const writeKeyValue = (random, table, column, known) =>
{
  // The rowid takes nothing but an integer, which is what most of the values are not.
  return table.hasAlias && column === 'a' && !isPicked(random, 6)
    ? random.pickFrom(['NULL', '1', '2', '3', '4', '5'])
    : writeGiven(random, known);
};

const writeInsert = (random, { tables, views, known }) =>
{
  const table = random.pickFrom([...tables, ...views]);
  const into = `INSERT${writeAlternative(random, 2)} INTO ${table.name}`;
  const columns = isPicked(random, 4) ? pickSome(random, columnNames) : columnNames;
  const names = `(${columns.join(', ')})`;
  const upserts = views.includes(table) ? '' : maybe(random, 3, () => writeUpsertsOf(random, table, known));

  if (isPicked(random, 5))
  {
    const operator = maybe(random, 3, () => random.pickFrom(['UNION ALL', 'UNION', 'EXCEPT', 'INTERSECT']));
    // The others read all rows before the LIMIT, which takes sqlite3 too long for a join on each run of a trigger.
    const canJoin = known.given.length === 0 || ['', 'UNION ALL'].includes(operator);
    const writeRead = () =>
    {
      const source = buildSource(random, known, { canJoin: canJoin });
      const results = columns.map((column) => (isPicked(random, 3)
        ? writeGiven(random, known)
        : random.pickFrom(source.names.filter((name) => name.endsWith(column)))));

      return `SELECT ${results.join(', ')} FROM ${source.from}${writeWhere(random, known, source.names)}`;
    };
    const more = operator === '' ? '' : ` ${operator} ${writeRead()}`;

    return `${into}${names} ${writeRead()}${more} LIMIT 3${upserts}`;
  }

  const rows = Array.from({ length: 1 + random.pickBelow(3) }, () =>
    `(${columns.map((column) => writeKeyValue(random, table, column, known)).join(', ')})`);

  return `${into}${names} VALUES ${rows.join(', ')}${upserts}`;
};

const writeUpsertsOf = (random, table, known) =>
{
  const updated = { ...known, given: [...known.given, ...qualifyNames('excluded')] };

  return writeUpserts(random, {
    targets: table.keys.map((columns) => `(${columns.join(', ')})`),
    writeAssignments: () => writeAssignments(random, table, updated),
    writeFilter: () => maybe(random, 3, () => ` WHERE ${writeCondition(random, updated)}`),
  });
};

// names holds what the statement calls the columns of the table by.
const writeAssignment = (random, table, known, names) =>
{
  const place = random.pickBelow(columnNames.length);
  const column = columnNames[place];

  return `${column} = ${random.pickFrom([
    () => writeKeyValue(random, table, column, known),
    () => writeKeyValue(random, table, column, known),
    () => `${names[place]} + 1`,
    () => random.pickFrom(names),
  ])()}`;
};

const writeAssignments = (random, table, known, names = columnNames) =>
{
  return Array.from({ length: 1 + random.pickBelow(2) }, () => writeAssignment(random, table, known, names)).join(', ');
};

const writeUpdate = (random, { tables, views, known }) =>
{
  const table = random.pickFrom([...tables, ...views]);
  const beside = besideRow(known, table);
  const assignments = writeAssignments(random, table, beside);

  return `UPDATE${writeAlternative(random, 2)} ${table.name} SET ${assignments}${writeWhere(random, beside)}`;
};

// A table or a view joined to others or to itself.
const writeUpdateFrom = (random, { tables, views, known }) =>
{
  const table = random.pickFrom([...tables, ...views]);
  const updated = qualifyNames(table.name);
  const joined = buildJoinedSource(random, known);
  const beside = { ...known, given: [...known.given, ...joined.names] };
  const update = `UPDATE${writeAlternative(random, 2)} ${table.name}`;
  const assignments = writeAssignments(random, table, beside, updated);
  const link = `${random.pickFrom(joined.names)} = ${random.pickFrom(updated)}`;
  const condition = maybe(random, 3, () => ` AND ${writeCondition(random, known, [...updated, ...joined.names])}`);

  return `${update} SET ${assignments} FROM ${joined.from} WHERE ${link}${condition}`;
};

const writeDelete = (random, { tables, views, known }) =>
{
  const table = random.pickFrom([...tables, ...views]);

  return `DELETE FROM ${table.name} WHERE ${writeCondition(random, besideRow(known, table))}`;
};

const writeRaise = (random, { known }) =>
{
  const { given } = known;
  const message = random.pickFrom(["'raised'", `'raised by ' || ${given[0]}`, `${given[0]}`, 'NULL']);
  const raise = random.pickFrom([
    'RAISE(IGNORE)', 'RAISE(IGNORE)', 'RAISE(IGNORE)',
    ...['ABORT', 'FAIL', 'ROLLBACK'].map((action) => `RAISE(${action}, ${message})`),
  ]);

  return `SELECT ${raise} WHERE ${writeCondition(random, known, given)}`;
};

const steps = repeatByWeight([
  [4, writeInsert], [3, writeUpdate], [1, writeUpdateFrom], [2, writeDelete], [2, writeRaise],
]);

// A trigger of table, which is a view for INSTEAD OF. tables and views are what its steps change, and read is what its
// queries are over.
const writeTrigger = (random, { table, time, event, tables, views, read, name, showsChanges }) =>
{
  const rows = [...(event === 'INSERT' ? [] : ['old']), ...(event === 'DELETE' ? [] : ['new'])];
  const names = table.isKeyless ? columnNames : [...columnNames, 'rowid'];
  const given = rows.flatMap((row) => names.map((column) => `${row}.${column}`));
  const counters = ['total_changes()', 'last_insert_rowid()', ...(showsChanges ? ['changes()'] : [])];
  const of = event === 'UPDATE' ? maybe(random, 3, () => ` OF ${pickSome(random, columnNames).join(', ')}`) : '';
  const known = { given: given, read: read };
  const target = { tables: tables, views: views, known: known };
  const notes = isPicked(random, 2)
    ? [`INSERT INTO log(what, a, b) VALUES ('${name}', ${random.pickFrom(given)}, ${random.pickFrom(counters)})`]
    : [];
  const body = Array.from({ length: 1 + random.pickBelow(3) }, () => random.pickFrom(steps)(random, target));
  const conditions = [
    ...(isPicked(random, 2)
      ? [`${random.pickFrom(given)} ${random.pickFrom(['IS NOT', '>', '='])} ${random.pickFrom([...values, ...given])}`]
      : []),
    ...(isPicked(random, 4) ? [writeCondition(random, known, given)] : []),
    // Triggers that set each other off come to an end by this.
    ...(body.every((step) => step.startsWith('SELECT')) ? [] : [`total_changes() < ${MOST_CHANGES}`]),
  ];
  const when = conditions.length === 0 ? '' : ` WHEN ${conditions.join(' AND ')}`;

  return `CREATE TRIGGER ${name} ${time} ${event}${of} ON ${table.name}${when} BEGIN ${
    [...notes, ...body].map((step) => `${step}; `).join('')}END`;
};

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
  const read = [...tables, ...views];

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
      ...Array.from({ length: random.pickBelow(6) }, (_, i) => writeTrigger(random, {
        table: random.pickFrom(tables),
        time: random.pickFrom(['BEFORE', 'AFTER']),
        event: random.pickFrom(events),
        tables: tables,
        views: views,
        read: read,
        name: `r${i}`,
        showsChanges: showsChanges,
      })),
      // Their steps change no view. A view that sets itself off changes no row, so that no count of them would end it.
      ...views.flatMap((view) => [...events, ...events.filter(() => isPicked(random, 2))].map((event, i) =>
        writeTrigger(random, {
          table: view,
          time: 'INSTEAD OF',
          event: event,
          tables: tables,
          views: [],
          read: read,
          name: `i${i}`,
          showsChanges: showsChanges,
        }))),
    ],
  };
};

const settings = [
  'BEGIN', 'BEGIN', 'BEGIN', 'COMMIT', 'COMMIT', 'COMMIT', 'ROLLBACK',
  'SAVEPOINT s', 'RELEASE s', 'ROLLBACK TO s',
  'PRAGMA defer_foreign_keys = 1', 'PRAGMA recursive_triggers = 1', 'PRAGMA recursive_triggers = 0',
  'PRAGMA foreign_keys = 1', 'PRAGMA foreign_keys = 1', 'PRAGMA foreign_keys = 0', 'DELETE FROM log',
];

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

  const known = { given: [], read: [...tables, ...views] };
  const change = random.pickFrom(changes)(random, { tables: tables, views: views, known: known });

  return `${change}${maybe(random, 3, () => writeReturning(random))}`;
};
