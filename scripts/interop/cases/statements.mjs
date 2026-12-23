import assert from 'node:assert/strict';

import { askForValue, expectAnswer } from '../bench.mjs';
import { createRandom } from '../random.mjs';
import { askSqlite, expectFewOtherFaults, expectNoFaults, formatAnswer, parseRefusal } from '../syntax/judging.mjs';
import { buildMutatedStatement, createMutationSource } from '../syntax/mutations.mjs';
import {
  buildRowsQuestion,
  buildStatementQuestion,
  decodeHex,
  decodeStatement,
  formatHeredoc,
  hexToStatement,
  joinLinesBehindSemicolon,
  normalizeLineEnds,
  normalizeShownText,
  statementToHex,
} from '../syntax/questions.mjs';

const DATABASE_NAME = 'test.db';
const MUTATED_COUNT = 20_000;
const SHOWN_LENGTH = 1000;
// Of the statements both refuse, the share for which SQLite may name another fault than the package does.
const MOST_OTHER_FAULTS = 0.02;
// Of the queries of the corpus, the smallest share that gives a row, without which the shell shows no names.
const FEWEST_NAMED = 0.5;
const NAME_SEPARATOR = String.fromCodePoint(0x1f);
const EXPLAIN_PATTERN = /^explain(?:\s+query\s+plan)?\b\s*/iu;

// The messages of the part of SQLite that plans and codes a query, which the package leaves to the planner.
const plannerPatterns = [/^no query solution$/u, /^too many RIGHT JOINs/u, /^at most \d+ tables in a join$/u];

const openSession = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, '.mode list\n.explain off', '');

  return { restartSteps: bench.restartSteps, sqlite: sqlite, schema: bench.startSchema() };
};

// The statements of tests/src/sqlite_schema/corpus, those over one schema together: { creations, statements }.
const askForCorpus = async (session) =>
{
  const rows = (await askForValue(session.schema, 'corpus')).split(';').map((row) => row.split(':'));
  const statementsBySchema = Map.groupBy(rows, ([, creations]) => creations);

  return Array.from(statementsBySchema, ([creations, entries]) => ({
    creations: creations.split(',').filter((creation) => creation !== '').map(hexToStatement),
    statements: entries.map(([statement]) => hexToStatement(statement)),
  }));
};

const setSchema = async (session, creations) =>
{
  const settings = [
    `.open --new ${DATABASE_NAME}`,
    '.dbconfig dqs_ddl on',
    '.dbconfig dqs_dml on',
    'PRAGMA synchronous = OFF;',
  ];
  await session.sqlite.ask(settings.join('\n'));

  for (const creation of creations)
  {
    await expectAnswer(session.sqlite, formatHeredoc([creation]), '');
  }

  await expectAnswer(session.schema, `read ${DATABASE_NAME}`, 'ok read');
};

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

// The verdict is 'taken', 'refused', 'refused for another fault', 'left to the planner', or 'fault' with the reasons.
const compareAnswers = (sqliteAnswer, packageAnswer) =>
{
  if (sqliteAnswer.isTaken && packageAnswer.isTaken)
  {
    const reasons = findAccessDifferences(sqliteAnswer, packageAnswer);

    return { verdict: reasons.length === 0 ? 'taken' : 'fault', reasons: reasons };
  }

  if (packageAnswer.isTaken)
  {
    return plannerPatterns.some((pattern) => pattern.test(sqliteAnswer.message))
      ? { verdict: 'left to the planner', reasons: [] }
      : { verdict: 'fault', reasons: ['only sqlite3 refuses it'] };
  }

  if (sqliteAnswer.isTaken)
  {
    return { verdict: 'fault', reasons: ['only the package refuses it'] };
  }

  if (sqliteAnswer.message !== packageAnswer.message)
  {
    return { verdict: 'refused for another fault', reasons: ['the messages differ'] };
  }

  return sqliteAnswer.place === packageAnswer.place
    ? { verdict: 'refused', reasons: [] }
    : { verdict: 'fault', reasons: ['the places of the error differ'] };
};

// The answers of both programs to a text. What stands behind its first statement would run, so it is cut off where the
// package says where that ends.
const askBoth = async (session, statement) =>
{
  const packageAnswer = await askPackage(session, statement);
  const text = packageAnswer.isTaken ? statement.slice(0, packageAnswer.tail) : statement;
  const sqliteAnswer = await askSqlite(session, buildAccessQuestion(text));

  return { text: text, sqliteAnswer: sqliteAnswer, packageAnswer: packageAnswer };
};

// sqlite3 does not run a statement behind EXPLAIN, but takes a function there that it does not know, so what the package
// refuses for its function is asked for once more without EXPLAIN.
const askBothBehindExplain = async (session, statement) =>
{
  const answers = await askBoth(session, EXPLAIN_PATTERN.test(statement) ? statement : `EXPLAIN ${statement}`);
  const { text, sqliteAnswer, packageAnswer } = answers;
  const isUnknownFunction = !packageAnswer.isTaken && packageAnswer.message.startsWith('no such function: ');

  return isUnknownFunction && sqliteAnswer.isTaken ? askBoth(session, text.replace(EXPLAIN_PATTERN, '')) : answers;
};

const judgeStatement = async (session, statement) =>
{
  const { text, sqliteAnswer, packageAnswer } = await askBothBehindExplain(session, statement);
  const { verdict, reasons } = compareAnswers(sqliteAnswer, packageAnswer);
  const shown = [
    decodeStatement(text),
    ...reasons,
    `sqlite3: ${formatAnswer(sqliteAnswer)}`,
    `package: ${formatAnswer(packageAnswer)}`,
  ];

  return { verdict: verdict, text: shown.map((line) => line.slice(0, SHOWN_LENGTH)).join('\n') };
};

const pickTexts = (judgements, verdict) =>
{
  return judgements.filter((judgement) => judgement.verdict === verdict).map((judgement) => judgement.text);
};

const checkJudgements = (judgements) =>
{
  expectNoFaults(pickTexts(judgements, 'fault'));
  const others = pickTexts(judgements, 'refused for another fault');
  expectFewOtherFaults(others, others.length + pickTexts(judgements, 'refused').length, MOST_OTHER_FAULTS);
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
  const session = await openSession(bench);
  const judgements = [];

  for (const { creations, statements } of await askForCorpus(session))
  {
    await setSchema(session, creations);
    judgements.push(...(await judgeStatements(session, creations, statements)));
  }

  checkJudgements(judgements);
};

const checkMutatedStatements = async (bench, seed) =>
{
  const session = await openSession(bench);
  const random = createRandom(seed);
  const corpus = await askForCorpus(session);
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

  checkJudgements(judgements);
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
  const session = await openSession(bench);
  const faults = [];
  let queryCount = 0;
  let namedCount = 0;

  for (const { creations, statements } of await askForCorpus(session))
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
