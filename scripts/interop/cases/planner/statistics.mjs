import { expectNoDifferences } from '../../differences.mjs';
import { compareDatabases, openInspectedSession } from '../../planner/databases.mjs';
import { compareStatement, findDifferences, startDatabase, withoutPlans } from '../../planner/sessions.mjs';
import { MANY_ROWS } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';

// ANALYZE on both sides, with the rows of sqlite_stat1 and their rowids behind each statement, and the whole database at
// the end.

const SHOWN_LENGTH = 200;

const statisticsOf = (database) => `SELECT rowid, * FROM ${database}.sqlite_stat1`;

// Behind an ANALYZE under each limit, and without one again.
const limits = [1, 2, 3, 10, 100, 0];

const underEachLimit = (statement = 'ANALYZE') =>
  limits.flatMap((limit) => [`PRAGMA analysis_limit = ${limit}`, statement]);

const columnNames = ['a', 'b', 'c', 'd', 'e'];

// An index for each number of columns, each kind of it, and each order.
const manyIndexes = columnNames.flatMap((_, i) =>
{
  const columns = columnNames.slice(0, i + 1);

  return [
    `CREATE INDEX plain${i} ON t(${columns.join(', ')})`,
    `CREATE INDEX descending${i} ON t(${columns.map((column) => `${column} DESC`).join(', ')})`,
    `CREATE INDEX folded${i} ON t(${columns.map((column) => `${column} COLLATE NOCASE`).join(', ')})`,
    `CREATE INDEX partial${i} ON t(${columns.join(', ')}) WHERE b > 2`,
    `CREATE INDEX computed${i} ON t(${columns.map((column) => `(${column} || 'x')`).join(', ')})`,
    `CREATE INDEX turned${i} ON t(${columns.toReversed().join(', ')})`,
  ];
});

const nullsSetup = ['', ' DESC'].flatMap((order, i) => [
  `CREATE TABLE one${i}(a)`,
  `CREATE UNIQUE INDEX one${i}_a ON one${i}(a${order})`,
  `INSERT INTO one${i} VALUES (NULL), (NULL), (3), (NULL), (4), (5), (NULL)`,
  `CREATE TABLE only${i}(a, b)`,
  `CREATE UNIQUE INDEX only${i}_a ON only${i}(a${order})`,
  `INSERT INTO only${i} VALUES (NULL, 1), (NULL, 2), (NULL, 3)`,
  `CREATE TABLE two${i}(a, b)`,
  `CREATE UNIQUE INDEX two${i}_ab ON two${i}(a${order}, b${order})`,
  `INSERT INTO two${i} VALUES (NULL, NULL), (NULL, NULL), (1, NULL), (1, NULL), (1, 2), (2, 2), (NULL, 2)`,
  `CREATE TABLE keyed${i}(a, b, PRIMARY KEY (b)) WITHOUT ROWID`,
  `CREATE UNIQUE INDEX keyed${i}_a ON keyed${i}(a${order})`,
  `INSERT INTO keyed${i} VALUES (NULL, 1), (NULL, 2), (3, 3), (NULL, 4), (5, 5)`,
  `CREATE TABLE pair${i}(a, b, c, PRIMARY KEY (b, c)) WITHOUT ROWID`,
  `CREATE UNIQUE INDEX pair${i}_a ON pair${i}(a${order})`,
  `INSERT INTO pair${i} VALUES (NULL, 1, 1), (NULL, 2, 1), (3, 3, 1), (NULL, 4, 1), (5, 5, 1)`,
]);

// How many entries have one value, as a share of all of them, on both sides of each number at which a figure changes.
const roundings = [
  [10, 9], [11, 10], [12, 11], [21, 20], [22, 20], [23, 20], [110, 100], [111, 100], [20, 10], [21, 10], [30, 10],
].map(([count, distinct]) => ({ name: `rounded_${count}_${distinct}`, count: count, distinct: distinct }));

const topics = [
  {
    name: 'indexes of one to five columns',
    setup: [
      'CREATE TABLE t(a, b, c, d, e)',
      `${MANY_ROWS} INSERT INTO t SELECT i % 3, i % 7, CASE i % 5 WHEN 0 THEN NULL WHEN 1 THEN 'x' ELSE 'X' END, ` +
        'i % 11 / 2.0, i / 4 FROM n LIMIT 400',
      ...manyIndexes,
    ],
    statements: ['ANALYZE', ...underEachLimit()],
  },
  { name: 'unique indexes with NULLs', setup: nullsSetup, statements: ['ANALYZE', ...underEachLimit()] },
  {
    name: 'figures that are rounded',
    setup: roundings.flatMap(({ name, count, distinct }) => [
      `CREATE TABLE ${name}(a)`,
      `CREATE INDEX ${name}_a ON ${name}(a)`,
      `${MANY_ROWS} INSERT INTO ${name} SELECT i % ${distinct} FROM n LIMIT ${count}`,
    ]),
    statements: ['ANALYZE'],
  },
  {
    name: 'values of every type',
    setup: [
      'CREATE TABLE t(a, b REAL, c TEXT COLLATE RTRIM)',
      "INSERT INTO t VALUES (1, 1, 'a'), (1.0, 1.5, 'a '), ('1', 1, 'a  '), (x'31', 2, 'b'), (NULL, NULL, NULL), " +
        "(NULL, 9e999, ''), (0.0, -0.0, ' '), (0, 0, 'A'), (9007199254740993, 1, 'a'), (9007199254740992.0, 1, 'ä')",
      'CREATE INDEX ta ON t(a)',
      'CREATE INDEX tb ON t(b, a)',
      'CREATE INDEX tc ON t(c)',
      'CREATE INDEX tcb ON t(c COLLATE NOCASE, b)',
    ],
    statements: ['ANALYZE', 'PRAGMA analysis_limit = 1', 'ANALYZE'],
  },
  {
    name: 'tables without a row or without an index',
    setup: [
      'CREATE TABLE empty(a UNIQUE)',
      'CREATE INDEX empty_part ON empty(a, a) WHERE a > 1',
      'CREATE TABLE bare(a)',
      'INSERT INTO bare VALUES (1), (2)',
      'CREATE TABLE bare_empty(a)',
      'CREATE TABLE part(a, b)',
      'INSERT INTO part VALUES (1, 2), (2, 2), (3, 4)',
      'CREATE INDEX part_none ON part(a, b) WHERE a > 5',
      'CREATE INDEX part_some ON part(b) WHERE a > 1',
      'CREATE TABLE alias(a INTEGER PRIMARY KEY)',
      'INSERT INTO alias VALUES (5), (6), (7)',
      'CREATE TABLE keyed(a, b, c, PRIMARY KEY (c, a)) WITHOUT ROWID',
      'INSERT INTO keyed VALUES (1, 1, 1), (2, 1, 1), (3, 2, 2)',
      'CREATE INDEX keyed_b ON keyed(b)',
      'CREATE UNIQUE INDEX keyed_ba ON keyed(b, a)',
      'CREATE TABLE keyed_empty(a PRIMARY KEY) WITHOUT ROWID',
    ],
    statements: [
      'ANALYZE', 'ANALYZE part', 'ANALYZE part_none', 'ANALYZE bare', 'ANALYZE empty', 'ANALYZE keyed',
      'ANALYZE keyed_b', 'ANALYZE sqlite_autoindex_keyed_1', 'ANALYZE sqlite_autoindex_empty_1',
    ],
  },
  {
    name: 'rows that change between',
    setup: ['CREATE TABLE t(a UNIQUE, b)', 'CREATE INDEX tb ON t(b)', 'CREATE TABLE u(a, b UNIQUE)'],
    statements: [
      'ANALYZE',
      'INSERT INTO t VALUES (1, 1), (2, 1), (3, 2)',
      'INSERT INTO u VALUES (1, 1), (2, 2)',
      'ANALYZE t',
      'ANALYZE',
      'DELETE FROM t WHERE a > 1',
      'ANALYZE tb',
      'ANALYZE main.u',
      'BEGIN',
      'INSERT INTO u VALUES (3, 3)',
      'ANALYZE',
      'ROLLBACK',
      'SAVEPOINT s',
      'DELETE FROM u',
      'ANALYZE u',
      'ROLLBACK TO s',
      'RELEASE s',
      'DROP INDEX tb',
      'DROP TABLE u',
      'ANALYZE main',
      'DELETE FROM sqlite_stat1',
      'ANALYZE',
      "UPDATE sqlite_stat1 SET tbl = 'gone', rowid = 9223372036854775000",
      'ANALYZE t',
    ],
  },
  {
    name: 'what is not counted',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE)',
      'INSERT INTO t VALUES (1, 2), (2, 3)',
      'CREATE VIEW v AS SELECT * FROM t',
      'CREATE TRIGGER r AFTER DELETE ON t BEGIN DELETE FROM t; END',
    ],
    statements: [
      'ANALYZE', 'ANALYZE sqlite_sequence', 'ANALYZE sqlite_schema', 'ANALYZE sqlite_stat1', 'ANALYZE v',
      'ANALYZE nosuch', 'ANALYZE nosuch.t', 'ANALYZE main.nosuch', 'ANALYZE main.t', 'ANALYZE "main"',
    ],
  },
  {
    name: 'many tables',
    setup: Array.from({ length: 40 }, (_, i) => [
      `CREATE TABLE "table ${i}"(a UNIQUE, b)`, `INSERT INTO "table ${i}" VALUES (1, 1), (2, ${i})`,
    ]).flat(),
    statements: ['ANALYZE'],
  },
  {
    // A transaction of the machine writes one database beside the temporary one, so no ANALYZE without a name comes
    // while another one is attached.
    name: 'more than one database',
    databases: ['main', 'temp', 'other'],
    setup: ['CREATE TABLE t(a UNIQUE)', 'INSERT INTO t VALUES (1), (2)'],
    statements: [
      'CREATE TEMP TABLE u(a, b)',
      'INSERT INTO u VALUES (1, 1)',
      'ANALYZE',
      'CREATE INDEX temp.ub ON u(b)',
      'ANALYZE',
      'ANALYZE temp',
      "ATTACH ':memory:' AS other",
      'CREATE TABLE other.t(a, b UNIQUE)',
      'INSERT INTO other.t VALUES (1, 1), (2, 2), (3, 3)',
      'ANALYZE other',
      'ANALYZE t',
      'ANALYZE u',
      'ANALYZE other.t',
      'ANALYZE ub',
      'DETACH other',
      'ANALYZE',
    ],
  },
  {
    name: 'the limit of a connection',
    setup: ['CREATE TABLE t(a, b)', `${MANY_ROWS} INSERT INTO t SELECT i / 1000, i FROM n`, 'CREATE INDEX ta ON t(a, b)'],
    statements: [
      'PRAGMA analysis_limit', 'PRAGMA analysis_limit = 50', 'ANALYZE', 'PRAGMA analysis_limit = -1', 'ANALYZE',
      'PRAGMA analysis_limit = 1000', 'ANALYZE', 'PRAGMA analysis_limit = 2999', 'ANALYZE',
      'PRAGMA analysis_limit = 3000', 'ANALYZE', 'PRAGMA analysis_limit = 5000000000', 'ANALYZE',
      'PRAGMA analysis_limit = 0', 'ANALYZE',
    ],
  },
  {
    // The key of sqlite_stat1 is none that a foreign key can point to.
    name: 'a foreign key to the statistics',
    setup: ['CREATE TABLE t(a UNIQUE)', 'INSERT INTO t VALUES (1)', 'CREATE TABLE u(a REFERENCES sqlite_stat1(tbl))'],
    statements: ['PRAGMA foreign_keys = 1', 'ANALYZE', 'ANALYZE', 'INSERT INTO u VALUES (NULL)', 'ANALYZE t'],
  },
];

const compareTopic = async (bench, { databases = ['main'], setup, statements }, options) =>
{
  const session = await openInspectedSession(bench);
  await startDatabase(session, { ...options, setup: setup });
  const differences = [];

  for (const statement of statements)
  {
    const compared = await compareStatement(session, statement);
    const read = await findDifferences(session, withoutPlans(databases.map(statisticsOf)));
    differences.push(...compared.differences, ...read.map((text) => `behind ${statement}\n${text}`));
  }

  const compared = await compareDatabases(session);
  expectNoDifferences([...differences, ...compared.differences].map((text) => text.slice(0, SHOWN_LENGTH * 4)));
};

export const plannerStatisticsCases = createTopicCases({
  subject: 'planner: ANALYZE',
  firstSeed: 84500,
  topics: topics,
  check: (bench, topic, { encoding }) => compareTopic(bench, topic, { encoding: encoding }),
});
