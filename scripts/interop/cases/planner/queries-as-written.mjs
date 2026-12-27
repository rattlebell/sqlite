import assert from 'node:assert/strict';

import { expectAnswer } from '../../bench.mjs';
import { askPackage, askSqlite, openSession, startDatabase } from '../../planner/sessions.mjs';
import { createTopicCases } from '../../topics.mjs';

// Queries behind FROM that sqlite3 writes into the query around them, or of which it leaves out what nobody reads,
// which can change the answer. Each one stands with both answers: the rows, or the message of the failure.

const FAR_DOWN = 'abs(-9223372036854775807 - (a = 2))';
const LISTED = "SELECT value AS v FROM json_each('[[1, 2, 3]]')";

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b)',
  'INSERT INTO t VALUES (1, 3), (2, 4)',
  'CREATE VIRTUAL TABLE ft USING fts5(words)',
  "INSERT INTO ft VALUES ('one two'), ('three')",
  'CREATE VIEW found AS SELECT words FROM ft',
  `CREATE VIEW listed AS ${LISTED}`,
];

const topics = [
  {
    name: 'a MATCH over a query',
    statements: ['found', '(SELECT words FROM ft)', 'c'].map((source) =>
      `WITH c AS (SELECT words FROM ft) SELECT length(words) FROM ${source} WHERE words MATCH 'one'`),
    sqliteAnswer: ['i:7'],
    packageAnswer: 'unable to use function MATCH in the requested context',
  },
  {
    name: 'a result that nobody reads',
    statements: [`SELECT b FROM (SELECT b, ${FAR_DOWN} AS e FROM t)`],
    sqliteAnswer: ['i:3', 'i:4'],
    packageAnswer: 'integer overflow',
  },
  {
    name: 'a count over results that nobody reads',
    statements: [`SELECT count(*) FROM (SELECT ${FAR_DOWN} AS e FROM t)`],
    sqliteAnswer: ['i:2'],
    packageAnswer: 'integer overflow',
  },
  {
    name: 'a result for a row that is left out',
    statements: ['WHERE a = 1', 'ORDER BY a LIMIT 1'].map((clause) =>
      `SELECT e FROM (SELECT a, ${FAR_DOWN} AS e FROM t) ${clause}`),
    sqliteAnswer: ['i:9223372036854775807'],
    packageAnswer: 'integer overflow',
  },
  {
    name: 'a result that is another value each time',
    statements: ['SELECT x = x FROM (SELECT random() AS x FROM t)'],
    sqliteAnswer: ['i:0', 'i:0'],
    packageAnswer: ['i:1', 'i:1'],
  },
  {
    name: 'a constant beside an aggregate over no row',
    statements: ['SELECT one, count(*) FROM (SELECT 1 AS one FROM t WHERE a > 5)'],
    sqliteAnswer: ['i:1,i:0'],
    packageAnswer: ['null,i:0'],
  },
  {
    name: 'JSON of a table-valued function',
    // The length of an array is 0 for a string.
    statements: ['listed', `(${LISTED})`, 'c', `(SELECT 1) CROSS JOIN (${LISTED})`].flatMap((source) =>
      ['json_array', 'json_group_array'].map((name) =>
        `WITH c AS (${LISTED}) SELECT json_array_length(${name}(v), '$[0]') FROM ${source}`)),
    sqliteAnswer: ['i:3'],
    packageAnswer: ['i:0'],
  },
];

const toAnswer = ({ rows, failure }) => (failure === null ? rows : failure.message);

const checkTopic = async (bench, { statements, sqliteAnswer, packageAnswer }, { encoding }) =>
{
  const session = await openSession(bench, 'fts5');
  await startDatabase(session, { encoding: encoding, setup: setup });
  // The sessions turn off what is asked for here.
  await expectAnswer(session.sqlite, '.output rows.txt\n.testctrl optimizations 0\n.output', '');

  for (const statement of statements)
  {
    assert.deepEqual(toAnswer(await askSqlite(session, statement)), sqliteAnswer, `sqlite3: ${statement}`);
    assert.deepEqual(toAnswer(await askPackage(session, statement)), packageAnswer, `the package: ${statement}`);
  }
};

export const plannerQueriesAsWrittenCases = createTopicCases({
  subject: 'planner: queries behind FROM as written',
  firstSeed: 0,
  topics: topics,
  check: checkTopic,
});
