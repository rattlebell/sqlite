import assert from 'node:assert/strict';

import { askForValue, expectAnswer } from '../bench.mjs';
import { createRandom } from '../random.mjs';
import { askForSchemaCorpus, openSchemaSession, setSchema } from '../schema/sessions.mjs';
import {
  askSqlite,
  compareAnswers,
  expectNoFaults,
  expectSameVerdicts,
  formatAnswer,
  parseRefusal,
  pickTexts,
} from '../syntax/judging.mjs';
import { buildMutatedStatement, createMutationSource } from '../syntax/mutations.mjs';
import {
  buildRowsQuestion,
  buildRunQuestion,
  buildStatementQuestion,
  decodeHex,
  decodeStatement,
  formatHeredoc,
  joinLinesBehindSemicolon,
  normalizeLineEnds,
  normalizeShownText,
  statementToHex,
} from '../syntax/questions.mjs';

const MUTATED_COUNT = 20_000;
const SHOWN_LENGTH = 1000;
// Of the statements both refuse, the share for which SQLite may name another fault than the package does.
const MOST_OTHER_FAULTS = 0.02;
// Of all statements, the share that only the package refuses, for a fault in a value nobody needs.
const MOST_UNSEEN_FAULTS = 0.0005;
// Of the queries of the corpus, the smallest share that gives a row, without which the shell shows no names.
const FEWEST_NAMED = 0.5;
const NAME_SEPARATOR = String.fromCodePoint(0x1f);
const EXPLAIN_PATTERN = /^explain(?:\s+query\s+plan)?\b\s*/iu;
const ALTER_PATTERN = /\balter\b/iu;
const HEARD_ACCESS_PATTERN = /^authorizer: (?<access>.*?) -> OK\n/gmsu;
const INSERT_PATTERN = /\binsert\b/iu;
const MEMBER_QUERY_PATTERN = /\bin\s*\(\s*select\b/iu;
const FURTHER_ROW_PATTERN = /\bvalues\b.*\)\s*,\s*\(/isu;
const UNSEEN_FAULT_PATTERN = new RegExp(
  `^(?:${[
    'row value misused',
    String.raw`sub-select returns \d+ columns - expected \d+`,
    'hex literal too big: .*',
    String.raw`misuse of aggregate: .*\(\)`,
    'no such collation sequence: .*',
  ].join('|')})$`,
  'su',
);
const UNREAD_ARGUMENTS_PATTERN = /^'.*' is not a function$/su;
const ROW_PROGRAM_PATTERN = /\bcreate\s+(?:temp(?:orary)?\s+)?trigger\b|\bforeign_keys\s*=\s*on\b/iu;
const QUERY_PATTERN = /^SELECT /u;
const UNREAD_SOURCE_PATTERN = /^READ '.*' '' \S+ \S+$/su;
const FUNCTION_PATTERN = /^FUNCTION /u;
const QUICK_CHECK_PATTERN = /^PRAGMA 'quick_check' /su;
const DEFAULT_FUNCTION_PATTERN = /^FUNCTION NULL '(?<functionName>.*)' NULL \S+$/su;

const askPackage = async (session, statement) =>
{
  const [state, ...words] = (await askForValue(session.schema, `prepare ${statementToHex(statement)}`)).split(' ');

  if (state === 'refused')
  {
    const [offset, message] = words;

    return parseRefusal(statement, offset, message);
  }

  assert.equal(state, 'taken', `no statement in ${decodeStatement(statement)}`);
  const [tail, accesses, names] = words;

  return {
    isTaken: true,
    tail: Number(tail),
    accesses: accesses.split(',').filter((access) => access !== '').map((access) => normalizeShownText(decodeHex(access))),
    names: names === '-' ? null : names.split(',').map((name) => normalizeShownText(decodeHex(name))),
  };
};

// The answer to a statement with the accesses the authorizer of the shell heard of before it.
const buildAccessQuestion = (statement) =>
{
  const { command, parseAnswer } = buildStatementQuestion(statement);

  return {
    command: `.auth on\n${command}\n.auth off`,
    // An error stands before or behind these lines.
    parseAnswer: (answer) => ({
      ...parseAnswer(answer.replaceAll(HEARD_ACCESS_PATTERN, '')),
      accesses: Array.from(answer.matchAll(HEARD_ACCESS_PATTERN), (match) => normalizeShownText(match.groups.access)),
    }),
  };
};

// The README of sqlite_schema names these differences. Of a query that reads another one, the planner of sqlite3 drops
// columns nobody needs, and then asks for a source that is read no more. And sqlite3 asks for the functions in the DEFAULT
// of a column that is read, which the statement does not name. The check of all rows that ADD COLUMN needs begins only as
// the statement runs, which it does not behind EXPLAIN.
const isKnownAccessDifference = ({ schemaText, statement }, access, queryCount) =>
{
  if (QUICK_CHECK_PATTERN.test(access))
  {
    return ALTER_PATTERN.test(statement);
  }

  const { functionName } = DEFAULT_FUNCTION_PATTERN.exec(access)?.groups ?? {};

  return functionName === undefined
    ? queryCount > 1 && UNREAD_SOURCE_PATTERN.test(access)
    : new RegExp(String.raw`\bdefault\b[^,]*\b${RegExp.escape(functionName)}\s*\(`, 'iu').test(schemaText);
};

// The planner of sqlite3 can look for a member of a query in the table itself, and then asks for no such query. And the
// parser computes a constant row of VALUES behind the first one before anybody is asked for its functions.
const isPassedOver = (statement, access) =>
{
  const isOfQuery = QUERY_PATTERN.test(access) || UNREAD_SOURCE_PATTERN.test(access);

  return (
    (isOfQuery && MEMBER_QUERY_PATTERN.test(statement)) ||
    (FUNCTION_PATTERN.test(access) && FURTHER_ROW_PATTERN.test(statement))
  );
};

const findAccessDifferences = (texts, sqliteAnswer, packageAnswer) =>
{
  const [heard, asked] = [sqliteAnswer, packageAnswer].map((answer) => new Set(answer.accesses));
  // sqlite3 asks for no query it dropped, and the text holds none of a view.
  const heardCount = sqliteAnswer.accesses.filter((access) => QUERY_PATTERN.test(access)).length;
  const queryCount = Math.max(heardCount, texts.statement.match(/\bselect\b/giu)?.length ?? 0);
  const isUnknown = (access) => !isKnownAccessDifference(texts, access, queryCount);
  const isAskedInVain = (access) => isUnknown(access) && !isPassedOver(texts.statement, access);

  return [
    ...Array.from(heard.difference(asked)).filter(isUnknown).map((access) => `only sqlite3 asks for ${access}`),
    ...Array.from(asked.difference(heard)).filter(isAskedInVain).map((access) => `only the package asks for ${access}`),
  ];
};

// sqlite3 finds some faults once it writes the program for a value, which it does not for the results and the ORDER BY of
// a query behind EXISTS, for a row in a row that a WHERE takes apart, for a column that INSERT names twice, nor for a
// comparison that finds a row by its key. And where INSERT copies a whole table, it does not look at the arguments behind
// that.
const isUnseenFault = (statement, sqliteAnswer, packageAnswer) =>
{
  if (!sqliteAnswer.isTaken || packageAnswer.isTaken)
  {
    return false;
  }

  const { message } = packageAnswer;

  return (
    UNSEEN_FAULT_PATTERN.test(message) || (INSERT_PATTERN.test(statement) && UNREAD_ARGUMENTS_PATTERN.test(message))
  );
};

// sqlite3 goes on behind some faults, and forgets the place of one once it writes the program of a trigger or of a foreign
// key. And ALTER TABLE reads a new CHECK in a query of its own, where it can find the place.
const isOtherPlace = ({ schemaText, statement }, sqliteAnswer, packageAnswer) =>
{
  const isSameFault = sqliteAnswer.message !== undefined && sqliteAnswer.message === packageAnswer.message;
  const isForgotten = sqliteAnswer.place === '' && ROW_PROGRAM_PATTERN.test(schemaText);

  return isSameFault && (isForgotten || ALTER_PATTERN.test(statement));
};

const judgeAnswers = (texts, sqliteAnswer, packageAnswer) =>
{
  if (isUnseenFault(texts.statement, sqliteAnswer, packageAnswer))
  {
    return { verdict: 'unseen fault', reasons: ['only the package refuses it'] };
  }

  return isOtherPlace(texts, sqliteAnswer, packageAnswer)
    ? { verdict: 'refused', reasons: [] }
    : compareAnswers(sqliteAnswer, packageAnswer, (...answers) => findAccessDifferences(texts, ...answers));
};

// Has both programs judge a statement behind EXPLAIN, where sqlite3 does not run it. What stands behind the statement
// would run, so it is cut off where the package says where that ends.
const askBehindExplain = async (session, statement) =>
{
  const explained = EXPLAIN_PATTERN.test(statement) ? statement : `EXPLAIN ${statement}`;
  const packageAnswer = await askPackage(session, explained);
  const text = packageAnswer.isTaken ? explained.slice(0, packageAnswer.tail) : explained;
  const sqliteAnswer = await askSqlite(session, buildAccessQuestion(text));

  return { text: text, sqliteAnswer: sqliteAnswer, packageAnswer: packageAnswer };
};

// The same with a statement that runs in sqlite3 and is taken back.
const askInEarnest = async (session, statement) =>
{
  const { command, parseAnswer } = buildRunQuestion(statement);
  const question = {
    command: ['SAVEPOINT before;', command, 'ROLLBACK TO before;', 'RELEASE before;'].join('\n'),
    parseAnswer: parseAnswer,
  };

  return {
    text: statement,
    sqliteAnswer: await askSqlite(session, question),
    packageAnswer: await askPackage(session, statement),
  };
};

// Behind EXPLAIN sqlite3 takes a function it does not know, and a table it would refuse once it is made.
const askBoth = async (session, statement) =>
{
  const answers = await askBehindExplain(session, statement);
  const isRefusedByPackageAlone = answers.sqliteAnswer.isTaken && !answers.packageAnswer.isTaken;

  return isRefusedByPackageAlone ? askInEarnest(session, answers.text.replace(EXPLAIN_PATTERN, '')) : answers;
};

const judgeStatement = async (session, schemaText, statement) =>
{
  const { text, sqliteAnswer, packageAnswer } = await askBoth(session, statement);
  const decoded = decodeStatement(text);
  const { verdict, reasons } = judgeAnswers({ schemaText: schemaText, statement: decoded }, sqliteAnswer, packageAnswer);
  const shown = [
    schemaText,
    decoded,
    ...reasons,
    `sqlite3: ${formatAnswer(sqliteAnswer)}`,
    `package: ${formatAnswer(packageAnswer)}`,
  ];

  return { verdict: verdict, text: shown.map((line) => line.slice(0, SHOWN_LENGTH)).join('\n') };
};

const judgeStatements = async (session, creations, statements) =>
{
  const judgements = [];
  const decodedCreations = creations.map(decodeStatement);

  for (const statement of statements)
  {
    session.restartSteps(...decodedCreations);
    judgements.push(await judgeStatement(session, decodedCreations.join('\n'), normalizeLineEnds(statement)));
  }

  return judgements;
};

const expectSoundJudgements = (judgements) =>
{
  expectSameVerdicts(judgements, MOST_OTHER_FAULTS);
  const unseenFaults = pickTexts(judgements, 'unseen fault');
  assert.ok(
    unseenFaults.length <= MOST_UNSEEN_FAULTS * judgements.length,
    [`only the package refuses ${unseenFaults.length} values that nobody needs`, ...unseenFaults].join('\n\n'),
  );
};

const checkCorpus = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const judgements = [];

  for (const { creations, statements } of await askForSchemaCorpus(session))
  {
    await setSchema(session, creations);
    judgements.push(...(await judgeStatements(session, creations, statements)));
  }

  expectSoundJudgements(judgements);
};

const checkMutatedStatements = async (bench, seed) =>
{
  const session = await openSchemaSession(bench);
  const random = createRandom(seed);
  const corpus = await askForSchemaCorpus(session);
  const { tokens } = createMutationSource(corpus.flatMap(({ statements }) => statements));
  const statementCount = corpus.reduce((count, { statements }) => count + statements.length, 0);
  const judgements = [];

  for (const { creations, statements } of corpus)
  {
    await setSchema(session, creations);
    const source = { tokenLists: createMutationSource(statements).tokenLists, tokens: tokens };
    const mutated = Array.from({ length: Math.ceil((MUTATED_COUNT * statements.length) / statementCount) }, () =>
      joinLinesBehindSemicolon(buildMutatedStatement(random, source)),
    ).filter((statement) => /\w/u.test(statement) && !/\bpragma\b/iu.test(statement));
    judgements.push(...(await judgeStatements(session, creations, mutated)));
  }

  expectSoundJudgements(judgements);
};

// A row of defaults in each table, as far as its constraints let one in.
const fillTables = async (session) =>
{
  const query = [
    'SELECT \'INSERT OR IGNORE INTO "\' || replace(name, \'"\', \'""\') || \'" DEFAULT VALUES;\' FROM pragma_table_list',
    "WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite%'",
  ];
  const { rows } = await askSqlite(session, buildRowsQuestion(query.join(' ')));
  await session.sqlite.ask(rows.join('\n'));
};

// The names of the columns of each query of the corpus that gives a row.
const checkResultNames = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const faults = [];
  let queryCount = 0;
  let namedCount = 0;

  for (const { creations, statements } of await askForSchemaCorpus(session))
  {
    await setSchema(session, creations);
    await fillTables(session);
    await expectAnswer(session.sqlite, `.headers on\n.separator "${NAME_SEPARATOR}"`, '');

    for (const statement of statements)
    {
      const packageAnswer = await askPackage(session, statement);

      if (!packageAnswer.isTaken || packageAnswer.names === null)
      {
        continue;
      }

      queryCount += 1;
      const answer = normalizeShownText(await session.sqlite.ask(formatHeredoc([statement])));
      const names = packageAnswer.names.join(NAME_SEPARATOR);

      if (answer === '')
      {
        continue;
      }

      namedCount += 1;

      if (!answer.startsWith(`${names}\n`))
      {
        faults.push([decodeStatement(statement), `sqlite3: ${answer}`, `package: ${names}`].join('\n'));
      }
    }

    await expectAnswer(session.sqlite, '.headers off\n.separator "|"', '');
  }

  expectNoFaults(faults);
  assert.ok(namedCount >= FEWEST_NAMED * queryCount, `only ${namedCount} of ${queryCount} queries give a row`);
};

export const statementCases = [
  { name: 'statements: the corpus over its schemas', run: checkCorpus },
  { name: 'statements: the names of the result columns', run: checkResultNames },
  ...[0, 1].map((seed) => ({
    name: `statements: ${MUTATED_COUNT} mutated statements, seed ${seed}`,
    run: (bench) => checkMutatedStatements(bench, seed),
  })),
];
