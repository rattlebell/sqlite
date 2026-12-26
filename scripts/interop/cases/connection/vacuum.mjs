import { checkVacuumCrash, victims } from '../../connection/crashes.mjs';
import { openVacuumingSession } from '../../connection/sessions.mjs';
import { compareSideStatements } from '../../connection/side-files.mjs';
import { formatLayout, plainLayout } from '../../layouts.mjs';
import { MANY_ROWS } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';

// VACUUM as a statement among others: the form that a PRAGMA asks for before, what is refused, what stands behind it,
// and a program that is killed within it. What the pages of the new file hold is in cases/planner/vacuum.mjs.

const table = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)',
  `${MANY_ROWS} INSERT INTO t SELECT i, i * 7919 % 3001, hex(zeroblob(50)) || i FROM n`,
  'DELETE FROM t WHERE a % 3 = 0',
];

const small = ['CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (5, 2), (9, 3)'];

const FORM = ['PRAGMA page_size', 'PRAGMA auto_vacuum', 'PRAGMA freelist_count', 'PRAGMA page_count'];

const COUNTERS = 'SELECT changes(), total_changes(), last_insert_rowid()';

const topics = [
  {
    name: 'free pages and the counters',
    setup: table,
    statements: [
      'INSERT INTO t VALUES (9000, 9000, NULL)',
      'DELETE FROM t WHERE a > 100 AND a < 2000',
      ...FORM,
      'VACUUM',
      COUNTERS,
      ...FORM,
      'SELECT count(*), sum(a), sum(b) FROM t',
      'PRAGMA schema_version',
      'INSERT INTO t(b) VALUES (-1)',
      'VACUUM main',
      'PRAGMA integrity_check',
    ],
  },
  {
    name: 'another size of a page',
    setup: table,
    statements: [512, 65536, 1000, 0, 8192].flatMap((size) => [
      `PRAGMA page_size = ${size}`,
      'PRAGMA page_size',
      'VACUUM',
      ...FORM,
      'PRAGMA cache_size',
      'UPDATE t SET c = c || 1 WHERE a < 100',
      'VACUUM',
      'PRAGMA page_size',
    ]),
  },
  {
    name: 'another mode of auto-vacuum',
    setup: table,
    statements: ['full', 'incremental', 'none', 'incremental', 'full'].flatMap((mode) => [
      `PRAGMA auto_vacuum = ${mode}`,
      'VACUUM',
      ...FORM,
      'DELETE FROM t WHERE a % 6 = 1',
      'INSERT INTO t SELECT a + 6000, b + 6000, c FROM t WHERE a % 5 = 0 AND a < 1000',
      'DELETE FROM t WHERE a > 6000',
      'PRAGMA auto_vacuum',
    ]),
  },
  {
    name: 'in WAL mode',
    setup: table,
    statements: [
      'PRAGMA journal_mode = wal',
      'PRAGMA page_size = 1024',
      'PRAGMA auto_vacuum = full',
      'VACUUM',
      ...FORM,
      'PRAGMA journal_mode',
      "VACUUM INTO 'copy.db'",
      'PRAGMA journal_mode = delete',
      'VACUUM',
      ...FORM,
      'PRAGMA page_size = 1024',
      'VACUUM',
      ...FORM,
    ],
  },
  {
    name: 'what is refused',
    setup: small,
    files: { 'side_text.db': { text: 'no database' } },
    statements: [
      'BEGIN',
      'VACUUM',
      "VACUUM INTO 'copy.db'",
      'COMMIT',
      'SAVEPOINT s',
      'VACUUM',
      'RELEASE s',
      'VACUUM missing',
      'VACUUM INTO NULL',
      'VACUUM INTO 5',
      "VACUUM INTO x'41'",
      'VACUUM INTO a.b',
      "VACUUM INTO 'missing-folder/x.db'",
      "VACUUM INTO '.'",
      "VACUUM INTO 'side_text.db'",
      'PRAGMA query_only = 1',
      'VACUUM',
      "VACUUM INTO 'copy_read.db'",
      'PRAGMA query_only = 0',
      'SELECT * FROM t',
    ],
  },
  {
    name: 'into other files',
    setup: table,
    statements: [
      "VACUUM INTO 'copy.db'",
      "VACUUM INTO 'copy.db'",
      "VACUUM main INTO './' || 'copy_two.db'",
      "VACUUM INTO ''",
      "VACUUM INTO ':memory:'",
      'PRAGMA page_size = 1024',
      'PRAGMA auto_vacuum = full',
      "VACUUM INTO 'copy_small.db'",
      ...FORM,
      "ATTACH 'copy_small.db' AS copy",
      'PRAGMA copy.page_size',
      'SELECT count(*), sum(a) FROM copy.t',
      "VACUUM INTO 'copy_small.db'",
      "VACUUM INTO 'file:copy_uri.db?mode=rwc'",
      COUNTERS,
    ],
  },
  {
    name: 'an attached database and the temporary one',
    setup: small,
    files: { 'side.db': { setup: table } },
    statements: [
      "ATTACH 'side.db' AS side",
      'PRAGMA side.freelist_count',
      'VACUUM side',
      'PRAGMA side.freelist_count',
      'PRAGMA side.page_count',
      'PRAGMA page_count',
      "VACUUM side INTO 'copy_side.db'",
      'VACUUM temp',
      'CREATE TEMP TABLE x(a)',
      'INSERT INTO x VALUES (1), (2)',
      'VACUUM temp',
      'SELECT * FROM x',
      "VACUUM temp INTO 'copy_temp.db'",
      'VACUUM',
      'DETACH side',
      'VACUUM side',
    ],
  },
  {
    name: 'a schema of every kind',
    open: openVacuumingSession,
    setup: [
      ...table,
      'CREATE VIEW v AS SELECT a FROM t',
      'CREATE TRIGGER r AFTER INSERT ON t BEGIN UPDATE t SET c = 1 WHERE a = new.a; END',
      'CREATE INDEX i ON t(c DESC) WHERE a > 5',
      'CREATE TABLE keyed(a PRIMARY KEY, b) WITHOUT ROWID',
      'INSERT INTO keyed SELECT b, a FROM t',
      'CREATE TABLE counted(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      'INSERT INTO counted VALUES (70)',
      'CREATE TABLE child(a REFERENCES t(b))',
      'CREATE VIRTUAL TABLE f USING fts5(a)',
      "INSERT INTO f VALUES ('some words'), ('more words')",
      'ANALYZE t',
    ],
    statements: [
      'PRAGMA foreign_keys = ON',
      'INSERT INTO child SELECT b FROM t WHERE a < 50',
      'PRAGMA page_size = 2048',
      'VACUUM',
      'PRAGMA foreign_keys',
      'INSERT INTO child VALUES (-5)',
      'INSERT INTO t(b) VALUES (-5)',
      'SELECT a, c FROM t WHERE b = -5',
      'INSERT INTO counted DEFAULT VALUES',
      'SELECT * FROM counted',
      "INSERT INTO f VALUES ('words behind it')",
      "INSERT INTO f(f) VALUES ('integrity-check')",
      "VACUUM INTO 'copy.db'",
    ],
  },
  {
    name: 'an empty database',
    statements: ['VACUUM', "VACUUM INTO 'copy.db'", 'PRAGMA page_size = 512', 'VACUUM', ...FORM, 'CREATE TABLE t(a)'],
  },
];

const crashLayouts = [
  { ...plainLayout, pageSize: 1024, encoding: 'UTF-16le', autoVacuum: 'full' },
  plainLayout,
];

// The share of the pages that the journal or the log has at the kill. Behind the whole ones the pages of the new form
// go into the file itself.
const crashes = [
  { name: 'over the rollback journal, at its begin', isWalMode: false, writtenShare: 0, pragmas: [] },
  { name: 'over the rollback journal, in the middle', isWalMode: false, writtenShare: 0.5, pragmas: [] },
  {
    name: 'over the rollback journal, to another size of a page',
    isWalMode: false,
    writtenShare: 0.7,
    pragmas: ['PRAGMA page_size = 8192', 'PRAGMA auto_vacuum = incremental'],
  },
  { name: 'in WAL mode, at its begin', isWalMode: true, writtenShare: 0, pragmas: [] },
  { name: 'in WAL mode, in the middle', isWalMode: true, writtenShare: 0.4, pragmas: [] },
];

export const connectionVacuumCases = [
  ...createTopicCases({
    subject: 'VACUUM',
    firstSeed: 0,
    topics: topics,
    check: (bench, { name, statements, ...options }, { encoding }) =>
      compareSideStatements(bench, statements, { ...options, encoding: encoding }),
  }),
  ...victims.flatMap((victim) => crashes.flatMap(({ name, ...crash }) => crashLayouts.map((layout) => ({
    name: `VACUUM: ${victim.name} is killed ${name}, ${formatLayout(layout)}`,
    run: (bench) => checkVacuumCrash(bench, { victim: victim, layout: layout, ...crash }),
  })))),
];
