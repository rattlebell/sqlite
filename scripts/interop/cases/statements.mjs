import assert from 'node:assert/strict';

import { expectAnswer } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import { faultySchemas } from '../schema/fault-pairs.mjs';
import { askForSchemaCorpus, openSchemaSession, setSchema } from '../schema/sessions.mjs';
import { judgeStatementAnswers } from '../schema/statement-differences.mjs';
import { askPackage, askSqlite, expectSameVerdicts, formatAnswers, loadRows, pickTexts } from '../syntax/judging.mjs';
import { buildMutatedStatement, createMutationSource, narrowMutationSource } from '../syntax/mutations.mjs';
import {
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
import { createSeedCases } from '../topics.mjs';

const MUTATED_COUNT = 20_000;
const SHOWN_LENGTH = 1000;
// Of the statements both refuse, the share for which SQLite may name another fault than the package does.
const MOST_OTHER_FAULTS = 0.02;
// Of all statements, the share that only the package refuses, for a fault in a value nobody needs.
const MOST_UNSEEN_FAULTS = 0.0005;
// Of the queries of the corpus, the smallest share that gives a row, without which the shell shows no names.
const FEWEST_NAMED = 0.5;
const NAME_SEPARATOR = String.fromCodePoint(0x1f);

const buildNames = (letter, count) =>
{
  return Array.from({ length: count }, (_, i) => `${letter}${i}`).join(', ');
};

// A foreign key around the most columns that the limit on the depth of an expression lets through, from another table
// and from the table itself.
const wideKeys = [996, 997, 998, 999].flatMap((count) =>
{
  const [parent, child] = ['a', 'b'].map((letter) => buildNames(letter, count));

  return ['', 'ON DELETE CASCADE ON UPDATE CASCADE'].flatMap((actions) => [
    [
      `CREATE TABLE p(${parent}, PRIMARY KEY (${parent}))`,
      `CREATE TABLE child(${child}, FOREIGN KEY (${child}) REFERENCES p ${actions})`,
    ],
    [
      `CREATE TABLE p(${parent}, ${child}, UNIQUE (${parent}),
         FOREIGN KEY (${child}) REFERENCES p(${parent}) ${actions})`,
    ],
  ]).map((creations) => ({
    creations: ['PRAGMA foreign_keys = ON', ...creations],
    statements: ['DELETE FROM p', 'UPDATE p SET a0 = 1'],
  }));
});

const explainPattern = /^explain(?:\s+query\s+plan)?\b\s*/iu;
const heardAccessPattern = /^authorizer: (?<access>.*?) -> OK\n/gmsu;

const prepareStatement = async (session, statement) =>
{
  const command = `prepare ${statementToHex(statement)}`;
  const answer = await askPackage(session.schema, command, { statement: statement, state: 'taken' });

  if (!answer.isTaken)
  {
    return answer;
  }

  const [tail, accesses, names] = answer.words;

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
      ...parseAnswer(answer.replaceAll(heardAccessPattern, '')),
      accesses: Array.from(answer.matchAll(heardAccessPattern), (match) => normalizeShownText(match.groups.access)),
    }),
  };
};

// Has both programs judge a statement behind EXPLAIN, where sqlite3 does not run it. What stands behind the statement
// would run, so it is cut off where the package says where that ends.
const askBehindExplain = async (session, statement) =>
{
  const explained = explainPattern.test(statement) ? statement : `EXPLAIN ${statement}`;
  const packageAnswer = await prepareStatement(session, explained);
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
  const sqliteAnswer = await askSqlite(session, question);
  // The rollback parts a virtual table from its module, which reads its own tables once it is connected again. This
  // pragma connects every one, so that the authorizer hears of no such read with the next statement.
  await session.sqlite.ask('PRAGMA table_list;');

  return {
    text: statement,
    sqliteAnswer: sqliteAnswer,
    packageAnswer: await prepareStatement(session, statement),
  };
};

// Behind EXPLAIN sqlite3 takes a function it does not know, and a table it would refuse once it is made.
const askBoth = async (session, statement) =>
{
  const answers = await askBehindExplain(session, statement);
  const isRefusedByPackageAlone = answers.sqliteAnswer.isTaken && !answers.packageAnswer.isTaken;

  return isRefusedByPackageAlone ? askInEarnest(session, answers.text.replace(explainPattern, '')) : answers;
};

// ask is askBoth or askInEarnest, here and in what calls this.
const judgeStatement = async (session, schemaText, statement, ask) =>
{
  const { text, sqliteAnswer, packageAnswer } = await ask(session, statement);
  const texts = { schemaText: schemaText, statement: decodeStatement(text) };
  const { verdict, reasons } = judgeStatementAnswers(session.plannerRefusals, texts, sqliteAnswer, packageAnswer);
  const shown = [schemaText, texts.statement, ...reasons, ...formatAnswers(sqliteAnswer, packageAnswer)];

  return { verdict: verdict, text: shown.map((line) => line.slice(0, SHOWN_LENGTH)).join('\n') };
};

const judgeStatements = async (session, { creations, statements }, ask) =>
{
  const judgements = [];
  const decodedCreations = creations.map(decodeStatement);

  for (const statement of statements)
  {
    session.restartSteps(...decodedCreations);
    judgements.push(await judgeStatement(session, decodedCreations.join('\n'), normalizeLineEnds(statement), ask));
  }

  return judgements;
};

const judgeOverSchemas = async (session, schemas, ask) =>
{
  const judgements = [];

  for (const schema of schemas)
  {
    await setSchema(session, schema.creations);
    judgements.push(...(await judgeStatements(session, schema, ask)));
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
  expectSoundJudgements(await judgeOverSchemas(session, await askForSchemaCorpus(session), askBoth));
};

const checkMutatedStatements = async (bench, { random }) =>
{
  const session = await openSchemaSession(bench);
  const corpus = await askForSchemaCorpus(session);
  const source = createMutationSource(corpus.flatMap(({ statements }) => statements));
  const statementCount = corpus.reduce((count, { statements }) => count + statements.length, 0);
  const mutatedCorpus = corpus.map(({ creations, statements }) =>
  {
    const ownSource = narrowMutationSource(source, statements);
    const mutated = Array.from({ length: Math.ceil((MUTATED_COUNT * statements.length) / statementCount) }, () =>
      joinLinesBehindSemicolon(buildMutatedStatement(random, ownSource)),
    ).filter((statement) => /\w/u.test(statement) && !/\bpragma\b/iu.test(statement));

    return { creations: creations, statements: mutated };
  });

  expectSoundJudgements(await judgeOverSchemas(session, mutatedCorpus, askBoth));
};

// What each program says of a key over many columns, which the corpus of the package does not hold: up to how many
// columns it takes one.
const checkRowChanges = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const judgements = await judgeOverSchemas(session, wideKeys, askBoth);
  expectSameVerdicts(judgements, 0);
  assert.ok(pickTexts(judgements, 'taken').length > 0, 'the changes that are taken');
  assert.ok(pickTexts(judgements, 'refused').length > 0, 'the changes that are refused');
};

// Which of two faults a statement that changes rows ends with, and where in the text.
const checkFaultPairs = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const judgements = await judgeOverSchemas(session, faultySchemas, askInEarnest);
  expectSameVerdicts(judgements, 0);
  assert.equal(pickTexts(judgements, 'refused').length, judgements.length, 'the statements that both refuse');
};

// A row of defaults in each table, as far as its constraints let one in.
const fillTables = async (session) =>
{
  const query = [
    'SELECT \'INSERT OR IGNORE INTO "\' || replace(name, \'"\', \'""\') || \'" DEFAULT VALUES;\' FROM pragma_table_list',
    "WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite%'",
  ];
  await session.sqlite.ask((await loadRows(session, query.join(' '))).join('\n'));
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
      const packageAnswer = await prepareStatement(session, statement);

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

  expectNoDifferences(faults);
  assert.ok(namedCount >= FEWEST_NAMED * queryCount, `only ${namedCount} of ${queryCount} queries give a row`);
};

export const statementCases = [
  { name: 'statements: the corpus over its schemas', run: checkCorpus },
  { name: 'statements: the names of the result columns', run: checkResultNames },
  { name: 'statements: keys of many columns', run: checkRowChanges },
  { name: 'statements: the fault of two in a statement that changes rows', run: checkFaultPairs },
  ...createSeedCases(`statements: ${MUTATED_COUNT} mutated statements`, [0, 1], checkMutatedStatements),
];
