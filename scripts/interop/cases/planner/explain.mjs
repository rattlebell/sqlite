import { formatPlan } from '../../planner/plan-lines.mjs';
import { createPlannerCases, rowsToPlan } from '../../planner/sessions.mjs';
import { statementToHex } from '../../syntax/questions.mjs';

// EXPLAIN and EXPLAIN QUERY PLAN as statements of their own, on both sides. The cases compare the counters too, and
// a table is read behind each statement that would change it.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT)',
  "INSERT INTO t VALUES (1, 2, 'x'), (2, 3, 'y'), (3, 4, 'z')",
  'CREATE TABLE log(a)',
  'CREATE TRIGGER noting AFTER DELETE ON t BEGIN INSERT INTO log VALUES (old.a); END',
  'CREATE TABLE child(a REFERENCES t)',
];

const explained = [
  'SELECT 1',
  'SELECT * FROM t',
  'SELECT b FROM t WHERE a = 2',
  'SELECT b FROM t WHERE a = ?2 ORDER BY c',
  "SELECT b, 'x' FROM t ORDER BY b DESC LIMIT 1",
  'DELETE FROM t',
  'DELETE FROM t WHERE a = 1',
  'UPDATE t SET b = b + 1',
  "INSERT INTO t VALUES (4, 5, 'w')",
  'INSERT INTO t(b) SELECT b FROM t',
  'BEGIN',
  'COMMIT',
  'SAVEPOINT s',
  'CREATE TABLE u(a, b UNIQUE)',
  'CREATE TABLE u AS SELECT b FROM t',
  'CREATE TABLE IF NOT EXISTS t(a)',
  'ALTER TABLE t RENAME TO u',
  'DROP TABLE log',
  // The keys that point to t have it delete the rows first, which counts.
  'DROP TABLE t',
  'REINDEX',
  "ATTACH ':memory:' AS other",
  'DETACH other',
  'SELECT nosuch FROM t',
  'DELETE FROM nosuch',
  'INSERT INTO t VALUES (1)',
  'SELECT',
];

// The numbers of the lines are those of each side, and SQLite shows a cost in notused, where the package has 0.
const toPlanRows = (rows) =>
{
  const isNumbered = rows.every((row) => /^i:\d+,i:\d+,i:\d+,t:[^,]*$/u.test(row));

  return isNumbered ? formatPlan(rowsToPlan(rows)).map((line) => `t:${statementToHex(line)}`) : rows;
};

const textOrNull = /(?:null|t:[^,]*)/u.source;
const numberOrNull = /(?:null|i:-?\d+)/u.source;
const listingColumns = [
  /i:\d+/u.source, /t:[^,]+/u.source, numberOrNull, numberOrNull, numberOrNull, textOrNull, numberOrNull, textOrNull,
];
const listingPattern = new RegExp(`^${listingColumns.join(',')}$`, 'u');

// The opcodes are those of each side, so what is left is the first address and the kinds of the columns. Only the
// package leaves p1, p2, p3, and p5 out.
const toProgramRows = (rows) =>
{
  const isListing = rows.every((row) => listingPattern.test(row));

  return isListing ? rows.slice(0, 1).map((row) => row.split(',')[0]) : rows;
};

const buildStatements = (prefix, toComparedRows) =>
{
  const statements = [
    { sql: 'PRAGMA foreign_keys = ON' },
    ...explained.flatMap((statement) => [
      // So that the counters show whether the EXPLAIN sets them.
      { sql: 'UPDATE t SET c = c' },
      { sql: `${prefix} ${statement}`, toComparedRows: toComparedRows },
      { sql: 'SELECT * FROM t; SELECT * FROM log' },
    ]),
  ];

  return statements.map((statement) => ({ ...statement, isPlanLeftOut: true }));
};

const topics = [
  {
    name: 'explain query plan as a statement',
    statements: buildStatements('EXPLAIN QUERY PLAN', toPlanRows),
    buildSetup: () => setup,
  },
  {
    name: 'explain as a statement',
    statements: buildStatements('EXPLAIN', toProgramRows),
    buildSetup: () => setup,
  },
];

export const plannerExplainCases = createPlannerCases(83900, topics);
