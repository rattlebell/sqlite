import { expectNoDifferences } from '../../differences.mjs';
import { formatPlan } from '../../planner/plan-lines.mjs';
import {
  compareStatement, findDamage, openPlannerSession, rowsToPlan, startDatabase,
} from '../../planner/sessions.mjs';
import { statementToHex } from '../../syntax/questions.mjs';
import { createTopicCases } from '../../topics.mjs';

// EXPLAIN and EXPLAIN QUERY PLAN as statements of their own, on both sides. compareStatement compares the counters too,
// and a table is read behind each statement that would change it.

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

const topics = [
  { name: 'explain query plan as a statement', prefix: 'EXPLAIN QUERY PLAN', toComparedRows: toPlanRows },
  { name: 'explain as a statement', prefix: 'EXPLAIN', toComparedRows: toProgramRows },
];

const compareExplained = async (bench, { prefix, toComparedRows }, { encoding }) =>
{
  const session = await openPlannerSession(bench);
  await startDatabase(session, { encoding: encoding, setup: setup });
  const differences = [];

  const compare = async (statement, options) =>
  {
    const { difference } = await compareStatement(session, statement, { isPlanLeftOut: true, ...options });
    differences.push(...(difference === null ? [] : [difference]));
  };

  await compare('PRAGMA foreign_keys = ON');

  for (const statement of explained)
  {
    // So that the counters show whether the EXPLAIN sets them.
    await compare('UPDATE t SET c = c');
    await compare(`${prefix} ${statement}`, { toComparedRows: toComparedRows });
    await compare('SELECT * FROM t; SELECT * FROM log');
  }

  expectNoDifferences([...differences, ...(await findDamage(session))]);
};

export const plannerExplainCases = createTopicCases({
  subject: 'planner',
  firstSeed: 83900,
  topics: topics,
  check: compareExplained,
});
