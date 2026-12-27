import { expectAnswer } from '../../bench.mjs';
import { createBothAnswersCases } from '../../planner/both-answers.mjs';

// Queries behind FROM that do not go up into the query around them, but to which sqlite3 passes a condition from there,
// or of which it leaves out what nobody reads. That can change the answer.

const FAR_DOWN = (value) => `abs(-9223372036854775807 - (${value} = 2))`;

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b)',
  'INSERT INTO t VALUES (1, 3), (2, 4)',
];

const topics = [
  {
    name: 'a result that nobody reads',
    statements: [`SELECT b FROM (SELECT b, ${FAR_DOWN('a')} AS e FROM t LIMIT 9) WHERE b > 0`],
    sqliteAnswer: ['i:3', 'i:4'],
    packageAnswer: 'integer overflow',
  },
  {
    name: 'a count over results that nobody reads',
    statements: [`SELECT count(*) FROM (SELECT ${FAR_DOWN('a')} AS e FROM t LIMIT 9)`],
    sqliteAnswer: ['i:2'],
    packageAnswer: 'integer overflow',
  },
  {
    name: 'a result for a row that is left out',
    statements: [`SELECT e FROM (SELECT a, ${FAR_DOWN('max(a)')} AS e FROM t GROUP BY a) WHERE a = 1`],
    sqliteAnswer: ['i:9223372036854775807'],
    packageAnswer: 'integer overflow',
  },
];

export const plannerQueriesAsWrittenCases = createBothAnswersCases({
  subject: 'planner: queries behind FROM as written',
  commandSet: 'planner',
  setup: setup,
  topics: topics,
  // The sessions turn off what is asked for here.
  prepare: ({ sqlite }) => expectAnswer(sqlite, '.output rows.txt\n.testctrl optimizations 0\n.output', ''),
});
