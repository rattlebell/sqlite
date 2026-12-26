import { askForValue, expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import {
  askPackage, askSqlite, findAnswerDifferences, isInTransaction, openSession, startDatabase,
} from '../../planner/sessions.mjs';
import { findDifferencesBehind } from '../../planner/shown-statements.mjs';
import { MANY_ROWS } from '../../planner/sql-parts.mjs';
import { buildRunQuestion, decodeHex, encodeStatement, statementToHex } from '../../syntax/questions.mjs';
import { createTopicCases } from '../../topics.mjs';

// What a program hears of its statements as they end, against .trace and .stats of the shell, and how a progress
// handler ends one, against .progress. The shell has no command for the hooks of a change, a commit, and a rollback,
// for the busy handler, and for an interrupt, so tests/sqlite/src/hooks holds these.

const rows = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
  `${MANY_ROWS} INSERT INTO t SELECT i, i * 7919 % 3001, i % 10 FROM n`,
  'CREATE TABLE u(a, b)',
  'INSERT INTO u SELECT a, b FROM t WHERE a % 100 = 0',
];

// Two kinds of statements are left out, whose counters differ: a DROP steps over the schema another way here, and
// sqlite3 counts no run of an EXPLAIN.
const measuredTopics = [
  {
    name: 'queries',
    setup: rows,
    statements: [
      'SELECT 1',
      'SELECT a FROM t WHERE a = 5',
      'SELECT count(*) FROM t WHERE b > 5',
      'SELECT a FROM t WHERE a > 5 LIMIT 3',
      'SELECT a FROM t ORDER BY b LIMIT 5',
      'SELECT a FROM t ORDER BY a DESC LIMIT 5',
      'SELECT c, count(*) FROM t GROUP BY c ORDER BY 2, 1',
      'SELECT DISTINCT c FROM t',
      'SELECT count(*) FROM u AS x JOIN u AS y ON x.b = y.b',
      'SELECT max(a), min(b) FROM t',
      'VALUES (1), (2), (3)',
      "SELECT 'a text'",
      'SELECT ?1, :name',
    ],
  },
  {
    name: 'changes',
    setup: [...rows, 'CREATE UNIQUE INDEX i ON u(a)'],
    statements: [
      'INSERT INTO u VALUES (1, 2), (3, 4)',
      'INSERT INTO u VALUES (5, 6), (1, 2)',
      'INSERT INTO u SELECT a + 9000, b FROM t WHERE c = 5',
      'UPDATE t SET c = c + 1 WHERE b < 100',
      'UPDATE t SET c = c + 1 WHERE a = 7 RETURNING c',
      'DELETE FROM t WHERE b > 2900',
      'DELETE FROM u',
      'CREATE TABLE v(a)',
      'BEGIN',
      'INSERT INTO v VALUES (1)',
      'SAVEPOINT s',
      'ROLLBACK TO s',
      'RELEASE s',
      'COMMIT',
      'COMMIT',
    ],
  },
];

const STEPS = ['Fullscan Steps', 'Sort Operations', 'Autoindex Inserts'];
const RUNS = ['Reprepare operations', 'Number of times run'];

const statsPattern = /^(?<name>[A-Z][\w -]+): +(?<count>\d+)$/gmu;
const filterPattern = /^Bloom filter bypass taken: +(?<hits>\d+)\/(?<all>\d+)$/mu;
const endPattern = /^(?<text>.*?);? -- \d+ ns$/gmu;
// A line of .stats or the end of a statement.
const measurePattern = /^[A-Z][\w -]+: +\d+(?:\/\d+)?$| -- \d+ ns$/u;

// The counters in the order in which the command measured gives them, or '-' for a statement that never ran.
const parseShownCounters = (answer) =>
{
  const counts = new Map(Array.from(answer.matchAll(statsPattern), ({ groups }) => [groups.name, groups.count]));

  if (counts.size === 0)
  {
    return '-';
  }

  const { hits = '0', all = '0' } = filterPattern.exec(answer)?.groups ?? {};

  const [steps, runs] = [STEPS, RUNS].map((names) => names.map((name) => counts.get(name)));

  return [...steps, hits, Number(all) - Number(hits), ...runs].join('|');
};

// The shell tells the text and the time of an end. How many rows and which code the package tells with it is held
// against what the same statement printed.
const compareMeasures = async ({ sqlite, packageProgram }, statement) =>
{
  const question = buildRunQuestion(encodeStatement(statement));
  const command = `.trace --profile --plain stdout\n.stats stmt\n${question.command}\n.stats off\n.trace off`;
  const shown = `${await sqlite.ask(command)}\n`;
  const { isTaken } = question.parseAnswer(shown);
  const shownRows = shown.split('\n').filter((line) => line !== '' && !measurePattern.test(line));
  const sqliteLines = [
    `texts ${Array.from(shown.matchAll(endPattern), ({ groups }) => groups.text).join('\n')}`,
    `counters ${parseShownCounters(shown)}`,
    ...(isTaken ? [`rows ${shownRows.length}`] : []),
    isTaken ? 'ends well' : 'fails',
  ];

  const answer = await askForValue(packageProgram, `measured ${statementToHex(encodeStatement(statement))}`);
  const [ends, counters] = answer.split(' ');
  const told = ends.split(',').filter((end) => end !== '').map((end) => end.split(':'));
  const hasFailed = told.some(([, , code]) => code !== '-');
  const packageLines = [
    `texts ${told.map(([text]) => decodeHex(text)).join('\n')}`,
    `counters ${counters}`,
    ...(hasFailed ? [] : [`rows ${told.reduce((sum, [, count]) => sum + Number(count), 0)}`]),
    hasFailed ? 'fails' : 'ends well',
  ];

  const [sqliteText, packageText] = [sqliteLines, packageLines].map((lines) => lines.join('\n'));

  return sqliteText === packageText ? [] : [`sqlite3 tells\n${sqliteText}\nthe package tells\n${packageText}`];
};

const compareMeasuredTopic = async (bench, { statements, setup }, { encoding }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { encoding: encoding, setup: setup });
  expectNoDifferences(await findDifferencesBehind(statements, (statement) => compareMeasures(session, statement)));
};

// The two programs of one statement have other numbers of instructions, so each one here takes either far fewer than
// the interval or far more.
const INTERVAL = 2000;

// SQLITE_INTERRUPT.
const INTERRUPTED = '9';

// What the shell prints as its handler ends a statement.
const limitPattern = /\n?Progress limit reached \(1\)/u;

const REMAINING_ROWS = 'SELECT count(*), sum(a), sum(b) FROM u';

const limitedTopics = [
  {
    name: 'outside a transaction',
    setup: rows,
    statements: ['SELECT a FROM t WHERE a = 5', 'SELECT sum(b) FROM t', 'UPDATE t SET b = b + 1', 'DELETE FROM u'],
  },
  {
    name: 'a query in a transaction',
    setup: rows,
    statements: ['BEGIN', 'INSERT INTO u VALUES (1, 2)', 'SELECT sum(b) FROM t', 'SELECT count(*) FROM u', 'COMMIT'],
  },
  {
    name: 'a change in a transaction',
    setup: rows,
    statements: ['BEGIN', 'INSERT INTO u VALUES (1, 2)', 'INSERT INTO u SELECT a, b FROM t', 'ROLLBACK'],
  },
];

// Runs a statement under a handler that ends it as soon as it is asked. The rows of one that ends well are left to the
// other cases.
const compareLimited = async (session, statement) =>
{
  const { sqlite, packageProgram } = session;
  const encoded = encodeStatement(statement);
  const question = buildRunQuestion(encoded);
  await expectAnswer(sqlite, `.progress ${INTERVAL} --limit 1 --quiet`, '');
  const shown = await sqlite.ask(question.command);
  await expectAnswer(sqlite, '.progress 0', '');
  const sqliteAnswer = question.parseAnswer(`${shown.replace(limitPattern, '')}\n`);
  const answer = await askForValue(packageProgram, `limited ${INTERVAL} ${statementToHex(encoded)}`);
  const [, , , , , code, message] = answer.split(' ');

  const sqliteText = [
    limitPattern.test(shown) ? 'is asked' : 'is not asked',
    sqliteAnswer.isTaken ? 'takes it' : `fails: ${sqliteAnswer.message}`,
    (await isInTransaction(session)) ? 'transaction' : 'autocommit',
  ].join(', ');
  const packageText = [
    code === INTERRUPTED ? 'is asked' : 'is not asked',
    message === undefined ? 'takes it' : `fails: ${decodeHex(message)}`,
    await askForValue(packageProgram, 'state'),
  ].join(', ');

  return [
    ...(sqliteText === packageText ? [] : [`sqlite3 ${sqliteText}\nthe package ${packageText}`]),
    // What stayed of the changes.
    ...findAnswerDifferences(await askSqlite(session, REMAINING_ROWS), await askPackage(session, REMAINING_ROWS)),
  ];
};

const compareLimitedTopic = async (bench, { statements, setup }, { encoding }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { encoding: encoding, setup: setup });
  expectNoDifferences(await findDifferencesBehind(statements, (statement) => compareLimited(session, statement)));
};

export const connectionCounterCases = [
  ...createTopicCases({
    subject: 'the trace and the counters of a connection',
    firstSeed: 0,
    topics: measuredTopics,
    check: compareMeasuredTopic,
  }),
  ...createTopicCases({
    subject: 'the progress handler of a connection',
    firstSeed: 0,
    topics: limitedTopics,
    check: compareLimitedTopic,
  }),
];
