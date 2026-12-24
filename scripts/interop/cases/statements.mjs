import assert from 'node:assert/strict';

import { expectAnswer } from '../bench.mjs';
import { judgePreparation } from '../schema/refusals.mjs';
import { askForSchemaCorpus, openSchemaSession, setSchema } from '../schema/sessions.mjs';
import {
  askPackage, askSqlite, expectNoFaults, expectSameVerdicts, formatAnswers, loadRows, pickTexts,
} from '../syntax/judging.mjs';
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

const explainPattern = /^explain(?:\s+query\s+plan)?\b\s*/iu;
const alterPattern = /\balter\b/iu;
const heardAccessPattern = /^authorizer: (?<access>.*?) -> OK\n/gmsu;
const insertPattern = /\binsert\b/iu;
const blankPattern = String.raw`(?:\s|--[^\n]*|/\*[^]*?\*/)*`;
const memberQueryPattern = new RegExp(String.raw`\bin${blankPattern}\(${blankPattern}select\b`, 'iu');
const settledOrPattern = new RegExp(String.raw`\bor${blankPattern}\d|\b\d+${blankPattern}or\b`, 'iu');
const furtherRowPattern =new RegExp(String.raw`\bvalues\b.*\)${blankPattern},${blankPattern}\(`, 'isu');
const unseenFaultPattern = new RegExp(
  `^(?:${[
    'row value misused',
    String.raw`sub-select returns \d+ columns - expected \d+`,
    'hex literal too big: .*',
    String.raw`misuse of aggregate: .*\(\)`,
    'no such collation sequence: .*',
    String.raw`RAISE\(\) may only be used within a trigger-program`,
  ].join('|')})$`,
  'su',
);
const unreadArgumentsPattern = /^'.*' is not a function$/su;
const rowProgramPattern = /\bcreate\s+(?:temp(?:orary)?\s+)?trigger\b|\bforeign_keys\s*=\s*on\b/iu;
const queryPattern = /^SELECT /u;
const unreadSourcePattern = /^READ '.*' '' \S+ \S+$/su;
const functionPattern = /^FUNCTION /u;
const quickCheckPattern = /^PRAGMA 'quick_check' /su;
const defaultFunctionPattern = /^FUNCTION NULL '(?<functionName>.*)' NULL \S+$/su;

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

// The README of sqlite_schema names these differences. Of a query that reads another one, the planner of sqlite3 drops
// columns nobody needs, and then asks for a source that is read no more. And sqlite3 asks for the functions in the DEFAULT
// of a column that is read, which the statement does not name. The check of all rows that ADD COLUMN needs begins only as
// the statement runs, which it does not behind EXPLAIN.
const isKnownAccessDifference = ({ schemaText, statement }, access, queryCount) =>
{
  if (quickCheckPattern.test(access))
  {
    return alterPattern.test(statement);
  }

  const { functionName } = defaultFunctionPattern.exec(access)?.groups ?? {};

  return functionName === undefined
    ? queryCount > 1 && unreadSourcePattern.test(access)
    : new RegExp(String.raw`\bdefault\b[^,]*\b${RegExp.escape(functionName)}\s*\(`, 'iu').test(schemaText);
};

// The planner of sqlite3 can look for a member of a query in the table itself, and then asks for no such query, nor for one
// beside a number that settles an OR. And the parser computes a constant row of VALUES behind the first one before anybody
// is asked for its functions.
const isPassedOver = (statement, access) =>
{
  const isOfQuery = queryPattern.test(access) || unreadSourcePattern.test(access);

  return (
    (isOfQuery && (memberQueryPattern.test(statement) || settledOrPattern.test(statement))) ||
    (functionPattern.test(access) && furtherRowPattern.test(statement))
  );
};

const findAccessDifferences = (texts, sqliteAnswer, packageAnswer) =>
{
  const [heard, asked] = [sqliteAnswer, packageAnswer].map((answer) => new Set(answer.accesses));
  // sqlite3 asks for no query it dropped, and the text holds none of a view.
  const heardCount = sqliteAnswer.accesses.filter((access) => queryPattern.test(access)).length;
  const queryCount = Math.max(heardCount, texts.statement.match(/\bselect\b/giu)?.length ?? 0);
  const isUnknown = (access) => !isKnownAccessDifference(texts, access, queryCount);
  const isAskedInVain = (access) => isUnknown(access) && !isPassedOver(texts.statement, access);

  return [
    ...Array.from(heard.difference(asked)).filter(isUnknown).map((access) => `only sqlite3 asks for ${access}`),
    ...Array.from(asked.difference(heard)).filter(isAskedInVain).map((access) => `only the package asks for ${access}`),
  ];
};

// sqlite3 finds some faults once it writes the program for a value, which it does not for the results and the ORDER BY of
// a query behind EXISTS, for a row in a row that a WHERE takes apart, for a column that INSERT names twice, for a column of
// a view that is not read, nor for a comparison that finds a row by its key. And where INSERT copies a whole table, it does
// not look at the arguments behind that.
const isUnseenFault = (statement, sqliteAnswer, packageAnswer) =>
{
  if (!sqliteAnswer.isTaken || packageAnswer.isTaken)
  {
    return false;
  }

  const { message } = packageAnswer;

  return unseenFaultPattern.test(message) || (insertPattern.test(statement) && unreadArgumentsPattern.test(message));
};

// sqlite3 goes on behind some faults, and forgets the place of one once it writes the program of a trigger or of a foreign
// key. And ALTER TABLE reads a new CHECK in a query of its own, where it can find the place.
const isOtherPlace = ({ schemaText, statement }, sqliteAnswer, packageAnswer) =>
{
  const isSameFault = sqliteAnswer.message !== undefined && sqliteAnswer.message === packageAnswer.message;
  const isForgotten = sqliteAnswer.place === '' && rowProgramPattern.test(schemaText);

  return isSameFault && (isForgotten || alterPattern.test(statement));
};

const judgeAnswers = (plannerRefusals, texts, sqliteAnswer, packageAnswer) =>
{
  if (isUnseenFault(texts.statement, sqliteAnswer, packageAnswer))
  {
    return { verdict: 'unseen fault', reasons: ['only the package refuses it'] };
  }

  if (isOtherPlace(texts, sqliteAnswer, packageAnswer))
  {
    return { verdict: 'refused', reasons: [] };
  }

  const { verdict, reasons } = judgePreparation(plannerRefusals, sqliteAnswer, packageAnswer);
  const differences = verdict === 'taken' ? findAccessDifferences(texts, sqliteAnswer, packageAnswer) : [];

  return { verdict: differences.length > 0 ? 'fault' : verdict, reasons: [...reasons, ...differences] };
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

const judgeStatement = async (session, schemaText, statement) =>
{
  const { text, sqliteAnswer, packageAnswer } = await askBoth(session, statement);
  const texts = { schemaText: schemaText, statement: decodeStatement(text) };
  const { verdict, reasons } = judgeAnswers(session.plannerRefusals, texts, sqliteAnswer, packageAnswer);
  const shown = [schemaText, texts.statement, ...reasons, ...formatAnswers(sqliteAnswer, packageAnswer)];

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

const checkMutatedStatements = async (bench, { random }) =>
{
  const session = await openSchemaSession(bench);
  const corpus = await askForSchemaCorpus(session);
  const source = createMutationSource(corpus.flatMap(({ statements }) => statements));
  const statementCount = corpus.reduce((count, { statements }) => count + statements.length, 0);
  const judgements = [];

  for (const { creations, statements } of corpus)
  {
    await setSchema(session, creations);
    const ownSource = narrowMutationSource(source, statements);
    const mutated = Array.from({ length: Math.ceil((MUTATED_COUNT * statements.length) / statementCount) }, () =>
      joinLinesBehindSemicolon(buildMutatedStatement(random, ownSource)),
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

  expectNoFaults(faults);
  assert.ok(namedCount >= FEWEST_NAMED * queryCount, `only ${namedCount} of ${queryCount} queries give a row`);
};

export const statementCases = [
  { name: 'statements: the corpus over its schemas', run: checkCorpus },
  { name: 'statements: the names of the result columns', run: checkResultNames },
  ...createSeedCases(`statements: ${MUTATED_COUNT} mutated statements`, [0, 1], checkMutatedStatements),
];
