import { writeFile } from 'node:fs/promises';

import { expectAnswer } from '../../bench.mjs';
import { compareConnectionTopic, findSessionDifferences } from '../../connection/sessions.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { buildLayouts, encodings, formatLayout } from '../../layouts.mjs';
import {
  openSession, openSessionFiles, PACKAGE_DATABASE, SQLITE_DATABASE, startDatabase, toSessionPath,
} from '../../planner/sessions.mjs';
import { MANY_ROWS } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';

// Every PRAGMA of the default build that both programs can answer alike: what it reads, what it takes, and what a bad
// value does. Left out is what tells of the build itself, such as the list of the functions, and what SQLite refuses
// while it prepares the statement, since a PRAGMA of the package acts and fails as it runs.

// Each value set, with a look at the setting behind it.
const setAndRead = (name, values) =>
{
  return [`PRAGMA ${name}`, ...values.flatMap((value) => [`PRAGMA ${name} = ${value}`, `PRAGMA ${name}`])];
};

// Words and numbers that a switch takes, or takes for off.
const SWITCH_VALUES = ['ON', 'off', 'TRUE', "'yes'", 'no', '2', '256', '-1', '0x10', "''", 'nonsense', '1.5', 'FULL'];

// defer_foreign_keys ends with a transaction, and a look at the state of sqlite3 behind each statement is one.
const SWITCHES = [
  'automatic_index', 'cell_size_check', 'checkpoint_fullfsync', 'empty_result_callbacks',
  'foreign_keys', 'full_column_names', 'fullfsync', 'ignore_check_constraints', 'legacy_alter_table',
  'read_uncommitted', 'recursive_triggers', 'reverse_unordered_selects', 'short_column_names', 'trusted_schema',
];

const NUMBERS = ['7', '0', '-7', "'12x'", 'abc', '0x10', '99999999999', '+3', '2.5'];

const table = ['CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)'];

// The numbers from 1 to 3000, for a statement of a session that needs many rows.
const numbers = `CREATE TABLE n AS ${MANY_ROWS} SELECT i FROM n`;

const family = [
  'CREATE TABLE p(a INTEGER PRIMARY KEY, b, UNIQUE (b))',
  'CREATE TABLE c(x REFERENCES p, y REFERENCES p(b), z)',
  'CREATE TABLE w(k PRIMARY KEY, x REFERENCES p) WITHOUT ROWID',
  "INSERT INTO p VALUES (1, 'one'), (2, 'two')",
  "INSERT INTO c VALUES (1, 'one', 0), (7, 'two', 0), (NULL, 'three', 0), (8, NULL, 0)",
  "INSERT INTO w VALUES ('k', 9), ('l', 1)",
];

const topics = [
  ...SWITCHES.map((name) => ({ name: `the switch ${name}`, statements: setAndRead(name, SWITCH_VALUES) })),
  {
    name: 'a switch within a transaction',
    setup: table,
    statements: [
      'BEGIN',
      'PRAGMA foreign_keys = ON',
      'PRAGMA foreign_keys',
      'PRAGMA defer_foreign_keys = ON',
      'PRAGMA defer_foreign_keys',
      'COMMIT',
      'PRAGMA defer_foreign_keys',
      'PRAGMA foreign_keys(1)',
      'PRAGMA foreign_keys',
    ],
  },
  {
    name: 'the numbers of a cache',
    setup: table,
    statements: [
      ...setAndRead('cache_size', NUMBERS),
      'PRAGMA cache_spill',
      ...setAndRead('main.cache_size', ['-100', '50']),
      ...setAndRead('cache_spill', ['20', '200', '-90', '1']),
      'PRAGMA cache_spill = 0',
      'PRAGMA cache_spill',
      'PRAGMA cache_spill = off',
      'PRAGMA cache_spill',
      'PRAGMA default_cache_size',
      'PRAGMA default_cache_size = -300',
      'PRAGMA default_cache_size',
      'PRAGMA cache_size',
      'PRAGMA shrink_memory',
      'SELECT * FROM t',
    ],
  },
  {
    name: 'the bounds of a file',
    setup: [...table, numbers],
    statements: [
      ...setAndRead('journal_size_limit', [...NUMBERS, '99999999999999999999']),
      ...setAndRead('max_page_count', ['100', '0', '-5', 'abc', "'50x'", '1', '99999999999', '200']),
      'PRAGMA page_count',
      'PRAGMA max_page_count = 5',
      'INSERT INTO t SELECT i + 10, hex(zeroblob(100)) || i FROM n',
      'SELECT count(*) FROM t',
      'PRAGMA max_page_count = 1000',
      'INSERT INTO t VALUES (9, 9)',
      ...setAndRead('mmap_size', ['0']),
      ...setAndRead('soft_heap_limit', ['0']),
      ...setAndRead('hard_heap_limit', ['0']),
    ],
  },
  {
    name: 'settings of a connection',
    setup: table,
    statements: [
      ...setAndRead('busy_timeout', NUMBERS),
      ...setAndRead('analysis_limit', ['100', '-5', 'abc', '99999999999', '0']),
      ...setAndRead('wal_autocheckpoint', ['5', '-1', '0', 'abc', '1000']),
      ...setAndRead('temp_store', ['file', 'MEMORY', '1', '0', '2', '3', 'nonsense', 'default']),
      ...setAndRead('threads', ['0']),
      'PRAGMA query_only = 1',
      'PRAGMA query_only',
      'INSERT INTO t VALUES (10, 10)',
      'CREATE TABLE u(a)',
      'CREATE TEMP TABLE u(a)',
      'SELECT count(*) FROM t',
      'PRAGMA query_only = 0',
      'INSERT INTO t VALUES (10, 10)',
      "SELECT 'a' LIKE 'A'",
      'PRAGMA case_sensitive_like',
      'PRAGMA case_sensitive_like = 1',
      "SELECT 'a' LIKE 'A', 'a' LIKE 'a'",
      'PRAGMA case_sensitive_like = 0',
      "SELECT 'a' LIKE 'A'",
      'PRAGMA no_such_pragma',
      'PRAGMA no_such_pragma = 3',
    ],
  },
  {
    name: 'synchronous',
    setup: table,
    statements: [
      ...setAndRead('synchronous', [
        'OFF', 'normal', 'FULL', 'extra', '0', '1', '2', '3', '4', '6', '7', '8', '9', '256', '257', 'nonsense', "''",
      ]),
      'PRAGMA temp.synchronous',
      'PRAGMA temp.synchronous = 2',
      'PRAGMA temp.synchronous',
      'BEGIN',
      'PRAGMA synchronous',
      'COMMIT',
    ],
  },
  {
    name: 'secure_delete',
    setup: table,
    statements: [
      ...setAndRead('secure_delete', []),
      ...['ON', 'fast', 'off', '2', '1', 'nonsense', 'FAST', '0'].flatMap((value) => [
        `PRAGMA secure_delete = ${value}`,
        'DELETE FROM t WHERE a = 1',
        'PRAGMA main.secure_delete',
      ]),
    ],
  },
  {
    name: 'locking_mode',
    setup: table,
    statements: [
      ...setAndRead('locking_mode', ['exclusive', 'nonsense', 'NORMAL']),
      ...setAndRead('main.locking_mode', ['exclusive']),
      'INSERT INTO t VALUES (4, 4)',
      'PRAGMA main.locking_mode = normal',
      'SELECT * FROM t',
      'PRAGMA locking_mode',
    ],
  },
  {
    name: 'journal_mode',
    setup: table,
    statements: [
      ...['truncate', 'PERSIST', 'memory', 'delete', 'nonsense', 'off', 'wal', 'delete', "''", 'wal', 'persist']
        .flatMap((mode, i) => [
          `PRAGMA journal_mode = ${mode}`,
          'PRAGMA journal_mode',
          'PRAGMA main.journal_mode',
          `INSERT INTO t VALUES (${i + 10}, ${i + 10})`,
          'BEGIN; DELETE FROM t; ROLLBACK',
          'SELECT count(*) FROM t',
        ]),
      'PRAGMA main.journal_mode = wal',
      'BEGIN',
      'PRAGMA journal_mode = delete',
      'ROLLBACK',
      'PRAGMA journal_mode = delete',
      'BEGIN',
      'PRAGMA journal_mode = wal',
      'PRAGMA journal_mode',
      'PRAGMA journal_mode = truncate',
      'COMMIT',
      'BEGIN IMMEDIATE',
      'PRAGMA journal_mode = persist',
      'INSERT INTO t VALUES (30, 30)',
      'PRAGMA journal_mode = delete',
      'ROLLBACK',
      'PRAGMA journal_mode',
      'SELECT count(*) FROM t',
      'CREATE TEMP TABLE x(a)',
      'PRAGMA temp.journal_mode',
      'PRAGMA temp.journal_mode = wal',
      'PRAGMA temp.journal_mode = memory',
      'PRAGMA temp.journal_mode',
    ],
  },
  {
    name: 'wal_checkpoint',
    setup: table,
    statements: [
      'PRAGMA wal_checkpoint',
      'PRAGMA wal_checkpoint(truncate)',
      'PRAGMA journal_mode = wal',
      'PRAGMA wal_checkpoint',
      // A transaction that has not used the database is in the way of no checkpoint.
      'INSERT INTO t VALUES (9, 9)',
      'BEGIN',
      'PRAGMA wal_checkpoint',
      'SELECT count(*) FROM t',
      'PRAGMA wal_checkpoint',
      'COMMIT',
      ...['passive', 'FULL', 'restart', 'truncate', 'noop', 'nonsense'].flatMap((mode, i) => [
        `INSERT INTO t VALUES (${i + 10}, ${i + 10})`,
        `PRAGMA wal_checkpoint(${mode})`,
        `PRAGMA main.wal_checkpoint = ${mode}`,
      ]),
      'PRAGMA temp.wal_checkpoint',
      'BEGIN',
      'INSERT INTO t VALUES (20, 20)',
      'PRAGMA wal_checkpoint',
      'COMMIT',
      'PRAGMA wal_checkpoint(truncate)',
      'SELECT count(*) FROM t',
      // A connection of the package has a file in WAL mode for itself, and the case reads the file behind this.
      'PRAGMA journal_mode = delete',
    ],
  },
  {
    name: 'the fields of the header',
    setup: table,
    statements: [
      ...setAndRead('user_version', NUMBERS),
      ...setAndRead('application_id', NUMBERS),
      'PRAGMA main.user_version = 77',
      'PRAGMA temp.user_version',
      'PRAGMA temp.user_version = 5',
      'PRAGMA temp.user_version',
      'PRAGMA schema_version',
      'BEGIN',
      'PRAGMA user_version = 78',
      'PRAGMA user_version',
      'ROLLBACK',
      'PRAGMA user_version',
      'PRAGMA page_count',
      'PRAGMA main.page_count',
      'PRAGMA freelist_count',
      'DROP TABLE t',
      'PRAGMA freelist_count',
      'PRAGMA page_count',
      'PRAGMA freelist_count = 5',
      'PRAGMA freelist_count',
      'PRAGMA page_size',
      'PRAGMA page_size = 1024',
      'PRAGMA page_size',
      'PRAGMA encoding',
    ],
  },
  ...['UTF-8', 'utf16le', 'UTF-16be'].map((encoding) => ({
    name: `the encoding ${encoding} of a file that has one`,
    setup: table,
    statements: [`PRAGMA encoding = '${encoding}'`, 'PRAGMA encoding', "SELECT hex('é')"],
  })),
  {
    // Once sqlite3 has read the schema without a row, it takes another encoding and can no longer read what it writes.
    name: 'the encoding of a file whose only table was dropped',
    setup: ['CREATE TABLE t(a)', 'DROP TABLE t'],
    statements: [
      "PRAGMA encoding = 'UTF-16be'",
      'PRAGMA encoding',
      'VACUUM',
      'PRAGMA encoding',
      ...table,
      "INSERT INTO t VALUES (4, 'größe')",
      'SELECT b, hex(CAST(b AS BLOB)) FROM t WHERE a = 4',
    ],
  },
  {
    name: 'pages that go back',
    autoVacuum: 'incremental',
    setup: [...table, numbers, 'INSERT INTO t SELECT i + 10, hex(zeroblob(200)) || i FROM n'],
    statements: [
      'PRAGMA auto_vacuum',
      'PRAGMA incremental_vacuum',
      'DELETE FROM t',
      ...['(3)', '(-1)', '(0)', '', '(5)'].flatMap((count) => [
        'PRAGMA freelist_count',
        'PRAGMA page_count',
        `PRAGMA incremental_vacuum${count}`,
        'INSERT INTO t SELECT i + 10, hex(zeroblob(50)) || i FROM n WHERE i < 200',
        'DELETE FROM t',
      ]),
      'BEGIN',
      'PRAGMA main.incremental_vacuum(2)',
      'PRAGMA freelist_count',
      'ROLLBACK',
      'PRAGMA freelist_count',
      'PRAGMA auto_vacuum = full',
      'PRAGMA auto_vacuum',
      'PRAGMA auto_vacuum = 0',
      'PRAGMA auto_vacuum',
      'PRAGMA auto_vacuum = incremental',
      'PRAGMA auto_vacuum',
    ],
  },
  {
    name: 'checks of a sound database',
    setup: family,
    statements: [
      'PRAGMA integrity_check',
      'PRAGMA quick_check',
      'PRAGMA integrity_check(5)',
      'PRAGMA integrity_check(p)',
      'PRAGMA quick_check(missing)',
      'PRAGMA main.quick_check(w)',
      'PRAGMA foreign_key_check',
      'PRAGMA foreign_key_check(c)',
      'PRAGMA foreign_key_check(w)',
      'PRAGMA foreign_key_check(p)',
      'PRAGMA main.foreign_key_check',
    ],
  },
  {
    name: 'checks of rows that a table forbids',
    setup: ['CREATE TABLE t(a NOT NULL, b CHECK (b > 0))', 'INSERT INTO t VALUES (1, 1)'],
    statements: [
      'PRAGMA ignore_check_constraints = ON',
      'INSERT INTO t VALUES (2, -2), (3, -3)',
      'PRAGMA integrity_check',
      'PRAGMA ignore_check_constraints = OFF',
      'PRAGMA integrity_check',
      'PRAGMA quick_check(1)',
      'PRAGMA integrity_check(t)',
    ],
  },
  {
    name: 'count_changes',
    setup: table,
    statements: [
      ...setAndRead('count_changes', ['ON']),
      'INSERT INTO t VALUES (10, 10), (11, 11)',
      'UPDATE t SET b = b + 100 WHERE a > 2',
      'DELETE FROM t WHERE a = 1',
      'DELETE FROM t WHERE a = 1',
      'INSERT INTO t VALUES (12, 12) RETURNING a',
      'INSERT INTO t VALUES (12, 12)',
      'DELETE FROM t',
      'CREATE TABLE u(a)',
      'PRAGMA count_changes = OFF',
      'INSERT INTO t VALUES (1, 1)',
    ],
  },
  {
    name: 'optimize over tables without rows',
    setup: ['CREATE TABLE empty(a UNIQUE)', 'CREATE TABLE plain(a)', 'INSERT INTO plain VALUES (1)'],
    statements: ['PRAGMA optimize(-1)', 'PRAGMA optimize(0x10002)', 'PRAGMA optimize(-1)'],
  },
  {
    // With five tables, the schema and the statistics among them, sqlite3 goes over them in the order of a hash.
    name: 'optimize',
    setup: [...table, 'CREATE INDEX i ON t(b)', numbers],
    statements: [
      'PRAGMA optimize(-1)',
      'PRAGMA optimize(3)',
      'PRAGMA optimize(0)',
      'PRAGMA optimize',
      'SELECT * FROM sqlite_stat1 ORDER BY tbl, idx',
      'PRAGMA optimize(-1)',
      'INSERT INTO t SELECT i + 10, i + 10 FROM n',
      'PRAGMA optimize(-1)',
      'PRAGMA optimize',
      'PRAGMA analysis_limit',
    ],
  },
  {
    name: 'what a connection has',
    setup: table,
    statements: [
      'PRAGMA pragma_list',
      'PRAGMA temp.page_count',
      'CREATE TEMP TABLE x(a)',
      'PRAGMA temp.page_count',
      'PRAGMA temp.temp_store',
    ],
  },
];

const newLayouts = buildLayouts({ pageSizes: [512, 65536], encodings: encodings });

// A session over empty files, which have no encoding, unlike those of startDatabase.
const openEmptySession = async (bench) =>
{
  const session = await openSession(bench, 'connection');
  await Promise.all([SQLITE_DATABASE, PACKAGE_DATABASE].map((name) => writeFile(toSessionPath(bench, name), '')));
  await openSessionFiles(session);

  return session;
};

// Has another connection run statements over the file of each side.
const runBeside = async ({ inspector }, statements) =>
{
  const script = statements.map((sql) => `${sql};`).join('\n');

  for (const name of [SQLITE_DATABASE, PACKAGE_DATABASE])
  {
    await expectAnswer(inspector, `.open ${name}\n${script}\n.open :memory:`, '');
  }
};

// With a mode that has a pointer map, auto_vacuum writes the first page, which settles the size of the pages. The
// encoding is open until the first table.
const compareNewLayout = async (bench, { pageSize, autoVacuum, encoding }) =>
{
  const session = await openEmptySession(bench);
  const names = ['page_size', 'encoding', 'auto_vacuum'];
  const readings = names.map((name) => `PRAGMA ${name}`);

  expectNoDifferences(await findSessionDifferences(session, [
    ...readings,
    'PRAGMA page_count',
    'PRAGMA page_size = 1000',
    `PRAGMA page_size = ${pageSize}`,
    `PRAGMA encoding = '${encoding}'`,
    'PRAGMA page_size',
    'PRAGMA encoding',
    'PRAGMA page_count',
    `PRAGMA auto_vacuum = ${autoVacuum}`,
    'PRAGMA page_count',
    'PRAGMA page_size = 8192',
    "PRAGMA encoding = 'UTF-16be'",
    ...readings,
    ...table,
    ...readings,
    'PRAGMA page_count',
    'PRAGMA page_size = 2048',
    "PRAGMA encoding = 'UTF-8'",
    'PRAGMA auto_vacuum = 0',
    ...readings,
    'SELECT * FROM t',
  ]));
};

// What writes the first page of a file and makes no table in it.
const firstWrites = [
  { name: 'user_version', statements: ['PRAGMA user_version = 5'] },
  { name: 'a transaction without a change', statements: ['BEGIN IMMEDIATE; COMMIT'] },
  { name: 'user_version within a transaction', statements: ['BEGIN', 'PRAGMA user_version = 5'], isOpen: true },
  { name: 'a table that was undone by another connection', statements: ['PRAGMA user_version = 5'], isUndone: true },
];

const encodedTable = [
  ...table,
  "INSERT INTO t VALUES (4, 'größe')",
  'SELECT b, hex(CAST(b AS BLOB)) FROM t WHERE a = 4',
  'PRAGMA encoding',
];

// PRAGMA encoding counts behind the first page, and no longer behind the first table.
const compareOpenEncoding = async (bench, { statements, isOpen = false, isUndone = false }) =>
{
  const session = await openEmptySession(bench);
  expectNoDifferences(await findSessionDifferences(session, [...statements, 'SELECT * FROM sqlite_schema']));

  if (isUndone)
  {
    await runBeside(session, ['BEGIN', 'CREATE TABLE t(a)', 'ROLLBACK']);
  }

  expectNoDifferences(await findSessionDifferences(session, [
    "PRAGMA encoding = 'UTF-16le'",
    'PRAGMA encoding',
    "PRAGMA encoding = 'UTF-16be'",
    'PRAGMA encoding',
    ...encodedTable,
    ...(isOpen ? ['COMMIT'] : []),
    "PRAGMA encoding = 'UTF-8'",
    'PRAGMA encoding',
  ]));
};

// Another connection settles the encoding of a file that this one has read and written while it was open.
const compareForeignEncoding = async (bench) =>
{
  const session = await openEmptySession(bench);
  const before = ['PRAGMA user_version = 5', 'SELECT * FROM sqlite_schema', 'PRAGMA encoding'];
  expectNoDifferences(await findSessionDifferences(session, before));
  await runBeside(session, ["PRAGMA encoding = 'UTF-16be'", 'CREATE TABLE u(a)']);
  expectNoDifferences(await findSessionDifferences(session, ['SELECT * FROM u', ...encodedTable]));
};

// What data_version tells of the changes of the connection itself, and of those of another one.
const compareDataVersion = async (bench) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { setup: table });
  const ownChange = ['PRAGMA data_version', 'INSERT INTO t VALUES (4, 4)', 'PRAGMA data_version'];
  const readings = ['PRAGMA data_version', 'SELECT * FROM t', 'PRAGMA main.data_version', 'PRAGMA temp.data_version'];
  expectNoDifferences(await findSessionDifferences(session, ownChange));
  await runBeside(session, ['INSERT INTO t VALUES (5, 5)']);
  expectNoDifferences(await findSessionDifferences(session, readings));
};

export const connectionPragmaCases = [
  ...createTopicCases({ subject: 'pragmas', firstSeed: 0, topics: topics, check: compareConnectionTopic }),
  ...newLayouts.map((layout) => ({
    name: `pragmas: the layout of an empty file, ${formatLayout(layout)}`,
    run: (bench) => compareNewLayout(bench, layout),
  })),
  ...firstWrites.map(({ name, ...firstWrite }) => ({
    name: `pragmas: the encoding behind ${name}`,
    run: (bench) => compareOpenEncoding(bench, firstWrite),
  })),
  { name: 'pragmas: the encoding that another connection settles', run: compareForeignEncoding },
  { name: 'pragmas: data_version', run: compareDataVersion },
];
