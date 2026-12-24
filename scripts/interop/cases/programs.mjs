import assert from 'node:assert/strict';

import { expectAnswer, isSqliteBusy, shortenAroundDifference } from '../bench.mjs';
import { encodeText, toSqlLiteral } from '../values.mjs';

// The same statements run on two databases with equal schemas: as programs built by hand on the one of the bench, and
// in sqlite3 on a reference beside it. An observer has both open, compares them, and holds a lock on both.

const REFERENCE_NAME = 'reference.db';
const LAYOUT = { pageSize: 4096, reserved: 0, encoding: 'UTF-8', autoVacuum: 'none' };
const OK = 'ok';
const BUSY = 5;
const CORRUPT_INDEX = 779;
const CONSTRAINT_NOT_NULL = 1299;
const CONSTRAINT_PRIMARY_KEY = 1555;
const CONSTRAINT_UNIQUE = 2067;
const PLAIN_ERROR = 1;

// The second table keeps the highest rowid it ever had in sqlite_sequence.
const tableNames = ['entry', 'numbered'];
const schemaSql = [
  'CREATE TABLE entry(id INTEGER PRIMARY KEY, a UNIQUE, b NOT NULL);',
  'CREATE TABLE numbered(id INTEGER PRIMARY KEY AUTOINCREMENT, a UNIQUE, b NOT NULL);',
].join(' ');

// A statement is { sql, toCommand, expected }, where toCommand takes the function that gives the words of a table by
// its name, and expected is OK or the extended result code both have to give.
const createStatement = (sql, toCommand) => ({ sql: sql, toCommand: toCommand, expected: OK });

const expecting = (statement, outcome) => ({ ...statement, expected: outcome });

const insert = (table, clause, rows) =>
{
  const tuples = rows.map((row) => `(${row.map(toSqlLiteral).join(', ')})`);
  const words = rows.map((row) => row.join(',')).join(';');

  return createStatement(
    `INSERT OR ${clause} INTO ${table}(a, b) VALUES ${tuples.join(', ')};`,
    (toTarget) => `insert ${clause.toLowerCase()} ${toTarget(table)} ${words}`,
  );
};

const moveRows = (table, amount) =>
{
  return createStatement(
    `UPDATE ${table} SET id = id + ${amount};`,
    (toTarget) => `move_rows ${toTarget(table)} ${amount}`,
  );
};

const deleteAbove = (table, bound) =>
{
  return createStatement(
    `DELETE FROM ${table} WHERE b > ${bound};`,
    (toTarget) => `delete_above ${toTarget(table)} ${bound}`,
  );
};

const begin = createStatement('BEGIN IMMEDIATE;', () => 'begin reserved');
const commit = createStatement('COMMIT;', () => 'commit');
const savepoint = (name) => createStatement(`SAVEPOINT ${name};`, () => `savepoint ${name}`);
const release = (name) => createStatement(`RELEASE ${name};`, () => `release ${name}`);
const rollBackTo = (name) => createStatement(`ROLLBACK TO ${name};`, () => `rollback_to ${name}`);

// The statement before, which failed, once more: sqlite3 gets its text again, and the machine steps it again.
const retry = (statement) => createStatement(statement.sql, () => 'retry');

const COUNTERS_SQL = 'SELECT changes(), total_changes(), last_insert_rowid();';

// The extended result code, which the message of sqlite3 leaves out and its log gives, but for a lock of another
// connection, which it does not log. An answer that is none of these stays as it is, so that no comparison holds.
const parseSqliteOutcome = (answer) =>
{
  if (answer === '')
  {
    return OK;
  }

  const code = /^\((\d+)\) statement aborts /mu.exec(answer)?.[1];

  if (code !== undefined)
  {
    return Number(code);
  }

  return isSqliteBusy(answer) ? BUSY : answer;
};

const parseProgramsOutcome = (answer) =>
{
  const code = /^error .*\((\d+)\)$/u.exec(answer)?.[1];

  return code === undefined ? answer : Number(code);
};

// Has the two run the statement and expects the same result code and the same counters of both.
const expectSameOutcome = async (opened, statement) =>
{
  const { reference, programs, toTarget } = opened;
  const { sql, toCommand, expected } = statement;
  const sqliteOutcome = parseSqliteOutcome(await reference.ask(sql));
  assert.equal(sqliteOutcome, expected, `the outcome of "${shortenAroundDifference(sql, '')}" in sqlite3`);
  const outcome = parseProgramsOutcome(await programs.ask(toCommand(toTarget)));
  assert.equal(outcome, expected, `the outcome of "${shortenAroundDifference(sql, '')}" in the machine`);
  await expectAnswer(programs, 'counters', `ok ${await reference.ask(COUNTERS_SQL)}`);
};

const askForRows = (observer, database) =>
{
  const rows = tableNames.map(
    (table) => `SELECT '${table}', id, quote(a), quote(b) FROM ${database}.${table} ORDER BY id;`,
  );

  return observer.ask([...rows, `SELECT rowid, name, seq FROM ${database}.sqlite_sequence ORDER BY rowid;`].join(' '));
};

const expectSameDatabases = async (observer) =>
{
  const expected = await askForRows(observer, 'reference');
  assert.equal(await askForRows(observer, 'main'), expected, 'the rows of the machine against those of sqlite3');
  await expectAnswer(observer, 'PRAGMA integrity_check;', 'ok');
};

// The words of a table for a command: its name, its root, that of its index, and that of sqlite_sequence if it has a
// row there.
const loadTargets = async (observer) =>
{
  const lines = (await observer.ask('SELECT name, rootpage FROM main.sqlite_schema;')).split('\n');
  const roots = new Map(lines.map((line) => line.split('|')));

  return (table) =>
  {
    const names = [table, `sqlite_autoindex_${table}_1`, ...(table === 'numbered' ? ['sqlite_sequence'] : [])];

    return [table, ...names.map((name) => roots.get(name))].join(',');
  };
};

const openBoth = async (bench) =>
{
  // The reference leaves the database of the bench, which it starts on, before anyone writes there.
  const reference = bench.startSqlite();
  await expectAnswer(reference, `.open ${REFERENCE_NAME}`, '');
  await expectAnswer(reference, schemaSql, '');
  await expectAnswer(reference, '.log stdout', '');
  const observer = bench.startSqlite();
  await expectAnswer(observer, schemaSql, '');
  await expectAnswer(observer, `ATTACH '${REFERENCE_NAME}' AS reference;`, '');
  const programs = await bench.startTrees('programs', LAYOUT);

  return { observer: observer, reference: reference, programs: programs, toTarget: await loadTargets(observer) };
};

const checkStatements = async (bench, statements) =>
{
  const opened = await openBoth(bench);

  for (const statement of statements)
  {
    await expectSameOutcome(opened, statement);
  }

  await expectSameDatabases(opened.observer);
};

const [one, two, three, four, five, six, seven] = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((text) =>
  encodeText(text, LAYOUT.encoding),
);
const firstRows = [
  [one, 'i:1'],
  [two, 'i:2'],
  // Two NULLs are no conflict in the index.
  ['null', 'i:3'],
  ['null', 'i:4'],
];

// What each clause gives for a row that breaks the index and for one with a NULL in the column b.
const clauseCodes = {
  ABORT: [CONSTRAINT_UNIQUE, CONSTRAINT_NOT_NULL],
  FAIL: [CONSTRAINT_UNIQUE, CONSTRAINT_NOT_NULL],
  ROLLBACK: [CONSTRAINT_UNIQUE, CONSTRAINT_NOT_NULL],
  IGNORE: [OK, OK],
  REPLACE: [OK, CONSTRAINT_NOT_NULL],
};

const createConflictCase = (table, clause, isInTransaction) =>
{
  const [uniqueCode, notNullCode] = clauseCodes[clause];
  const conflicting = [
    [three, 'i:5'],
    [four, 'i:6'],
    [one, 'i:7'],
    [five, 'i:8'],
  ];
  const incomplete = [
    [six, 'i:9'],
    [seven, 'null'],
  ];
  const statements = [
    expecting(insert(table, clause, conflicting), uniqueCode),
    expecting(insert(table, clause, incomplete), notNullCode),
    insert(table, 'ABORT', [['i:1', 'i:10']]),
  ];
  // ROLLBACK ends the transaction with the first failure, so nothing is left to commit.
  const ending = clause === 'ROLLBACK' ? expecting(commit, PLAIN_ERROR) : commit;
  const transaction = [begin, insert(table, 'ABORT', [['i:2', 'i:11']]), ...statements, ending];

  return {
    name: `programs: INSERT OR ${clause} into ${table} ${isInTransaction ? 'in a transaction' : 'under autocommit'}`,
    run: (bench) =>
      checkStatements(bench, [insert(table, 'ABORT', firstRows), ...(isInTransaction ? transaction : statements)]),
  };
};

// Enough rows for a table and an index of several pages.
const manyRows = Array.from({ length: 1000 }, (_, i) => [`i:${(i * 7919) % 10_007}`, `i:${i % 10}`]);

const statementCases = [
  {
    name: 'programs: an update moves rowids over a row set',
    statements: [
      insert('entry', 'ABORT', manyRows),
      moveRows('entry', -1),
      expecting(moveRows('entry', 1), CONSTRAINT_PRIMARY_KEY),
      moveRows('entry', 5000),
      insert('entry', 'ABORT', [[one, 'i:1']]),
    ],
  },
  {
    name: 'programs: a delete takes rows out while its scan runs',
    statements: [
      insert('entry', 'ABORT', manyRows),
      deleteAbove('entry', 6),
      insert('entry', 'ABORT', firstRows),
      deleteAbove('entry', 0),
      deleteAbove('entry', -1),
      insert('entry', 'ABORT', firstRows),
    ],
  },
  ...tableNames.map((table) => ({
    name: `programs: the rowids of ${table} after deletes`,
    statements: [
      insert(table, 'ABORT', firstRows),
      deleteAbove(table, 2),
      insert(table, 'ABORT', [[three, 'i:5']]),
      deleteAbove(table, 0),
      insert(table, 'ABORT', [[four, 'i:6']]),
      moveRows(table, 100),
      insert(table, 'ABORT', [[five, 'i:7']]),
      deleteAbove(table, 0),
      insert(table, 'ABORT', firstRows),
    ],
  })),
  {
    name: 'programs: savepoints with equal names',
    statements: [
      begin,
      insert('entry', 'ABORT', [[one, 'i:1']]),
      savepoint('outer'),
      insert('entry', 'ABORT', [[two, 'i:2']]),
      savepoint('same'),
      insert('entry', 'ABORT', [[three, 'i:3']]),
      savepoint('same'),
      insert('numbered', 'ABORT', [[four, 'i:4']]),
      rollBackTo('SAME'),
      insert('entry', 'ABORT', [[five, 'i:5']]),
      release('same'),
      insert('entry', 'ABORT', [[six, 'i:6']]),
      rollBackTo('same'),
      insert('numbered', 'ABORT', [[seven, 'i:7']]),
      rollBackTo('outer'),
      expecting(release('same'), PLAIN_ERROR),
      insert('entry', 'ABORT', [[three, 'i:8']]),
      release('outer'),
      commit,
    ],
  },
  {
    name: 'programs: a savepoint is the transaction',
    statements: [
      savepoint('whole'),
      insert('entry', 'ABORT', firstRows),
      savepoint('inner'),
      deleteAbove('entry', 1),
      rollBackTo('inner'),
      deleteAbove('entry', 3),
      release('whole'),
      expecting(commit, PLAIN_ERROR),
    ],
  },
];

// Both statements that can meet the lock of another connection do so, and go on once it is gone.
const checkBusy = async (bench) =>
{
  const opened = await openBoth(bench);
  const { observer } = opened;
  const written = insert('entry', 'ABORT', firstRows);

  // BEGIN IMMEDIATE takes the lock of every database that is attached.
  await expectAnswer(observer, 'BEGIN IMMEDIATE;', '');
  await expectSameOutcome(opened, expecting(written, BUSY));
  await expectSameOutcome(opened, expecting(retry(written), BUSY));
  await expectAnswer(observer, 'COMMIT;', '');
  await expectSameOutcome(opened, retry(written));

  // A reader lets the others change pages in memory, but not commit them.
  await expectSameOutcome(opened, begin);
  await expectSameOutcome(opened, deleteAbove('entry', 2));
  await expectAnswer(observer, 'BEGIN; SELECT count(*) FROM main.entry; SELECT count(*) FROM reference.entry;', '4\n4');
  await expectSameOutcome(opened, expecting(commit, BUSY));
  await expectAnswer(observer, 'COMMIT;', '');
  await expectSameOutcome(opened, retry(commit));

  await expectSameDatabases(observer);
};

// The type of the text is what it was before the column made an integer of it, and that of the column is what a DELETE
// computes, so every third row has its entry in another place of the index than its key.
const misplacedSql = [
  'CREATE TABLE misplaced(c INTEGER, f AS (typeof(c)));',
  'CREATE INDEX by_type ON misplaced(f);',
  "INSERT INTO misplaced SELECT iif(value % 3, value, '-9223372036854775809') FROM generate_series(1, 600);",
].join(' ');
const ENTRY_COUNTS_SQL = 'PRAGMA integrity_check(10000); SELECT count(*) FROM misplaced;';

const checkMisplacedEntries = async (bench) =>
{
  const reference = bench.startSqlite();
  await expectAnswer(reference, `.open ${REFERENCE_NAME}`, '');
  await expectAnswer(reference, misplacedSql, '');
  const observer = bench.startSqlite();
  await expectAnswer(observer, misplacedSql, '');
  const faults = await observer.ask('PRAGMA integrity_check(10000);');
  assert.equal(faults.split('\n').length, 200, 'the entries that stand under another key');
  const [tableRoot, indexRoot] = (await observer.ask('SELECT rootpage FROM sqlite_schema ORDER BY rowid;')).split('\n');
  const programs = await bench.startTrees('programs', LAYOUT);
  const toDeletion = (rowid) =>
    `delete_computed_key ${indexRoot} binary:asc,binary:asc 0 ${encodeText('integer', LAYOUT.encoding)},i:${rowid}`;

  for (const rowid of [300, 3, 600, 301, 1])
  {
    await expectAnswer(reference, `DELETE FROM misplaced WHERE rowid = ${rowid};`, '');
    await expectAnswer(programs, toDeletion(rowid), 'ok');
    await expectAnswer(programs, `delete_row ${tableRoot} ${rowid}`, 'ok');
    await expectAnswer(observer, ENTRY_COUNTS_SQL, await reference.ask(ENTRY_COUNTS_SQL));
  }

  assert.equal(parseProgramsOutcome(await programs.ask(toDeletion(300))), CORRUPT_INDEX, 'an entry that is gone');
};

export const programCases = [
  ...tableNames.flatMap((table) =>
    Object.keys(clauseCodes).flatMap((clause) =>
      [false, true].map((isInTransaction) => createConflictCase(table, clause, isInTransaction)),
    ),
  ),
  ...statementCases.map(({ name, statements }) => ({
    name: name,
    run: (bench) => checkStatements(bench, statements),
  })),
  { name: 'programs: a lock of sqlite3 is busy until it is gone', run: checkBusy },
  { name: 'programs: a delete finds index entries under another key', run: checkMisplacedEntries },
];
