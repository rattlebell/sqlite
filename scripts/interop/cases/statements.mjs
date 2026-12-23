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
// Of the queries of the corpus, the smallest share that gives a row, without which the shell shows no names.
const FEWEST_NAMED = 0.5;
const NAME_SEPARATOR = String.fromCodePoint(0x1f);
const EXPLAIN_PATTERN = /^explain(?:\s+query\s+plan)?\b\s*/iu;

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
    parseAnswer: (answer) => ({
      ...parseAnswer(answer),
      accesses: Array.from(answer.matchAll(/^authorizer: (?<access>.*) -> OK$/gmu), (match) =>
        normalizeShownText(match.groups.access),
      ),
    }),
  };
};

const findAccessDifferences = (sqliteAnswer, packageAnswer) =>
{
  const [heard, asked] = [sqliteAnswer, packageAnswer].map((answer) => new Set(answer.accesses));

  return [
    ...Array.from(heard.difference(asked), (access) => `only sqlite3 asks for ${access}`),
    ...Array.from(asked.difference(heard), (access) => `only the package asks for ${access}`),
  ];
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

const judgeStatement = async (session, statement) =>
{
  const { text, sqliteAnswer, packageAnswer } = await askBoth(session, statement);
  const { verdict, reasons } = compareAnswers(sqliteAnswer, packageAnswer, findAccessDifferences);
  const shown = [
    decodeStatement(text),
    ...reasons,
    `sqlite3: ${formatAnswer(sqliteAnswer)}`,
    `package: ${formatAnswer(packageAnswer)}`,
  ];

  return { verdict: verdict, text: shown.map((line) => line.slice(0, SHOWN_LENGTH)).join('\n') };
};

const judgeStatements = async (session, creations, statements) =>
{
  const judgements = [];

  for (const statement of statements)
  {
    session.restartSteps(...creations.map(decodeStatement));
    const { text, ...judgement } = await judgeStatement(session, normalizeLineEnds(statement));
    judgements.push({ ...judgement, text: [...creations.map(decodeStatement), text].join('\n') });
  }

  return judgements;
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

  expectSameVerdicts(judgements, MOST_OTHER_FAULTS);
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

  expectSameVerdicts(judgements, MOST_OTHER_FAULTS);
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
