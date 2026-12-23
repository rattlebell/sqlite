import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expectAnswer } from '../bench.mjs';
import { createRandom } from '../random.mjs';
import { buildMutatedStatement, createMutationSource } from '../syntax/mutations.mjs';
import {
  buildCompletenessQuestion,
  buildCreateQuestion,
  buildStatementQuestion,
  decodeStatement,
  formatErrorPlace,
  joinLinesBehindSemicolon,
  normalizeLineEnds,
  normalizeShownText,
} from '../syntax/questions.mjs';
import { findLimitedPrograms, findRefusal, judgeAnswers, parseRefusalTables } from '../syntax/refusals.mjs';

const readmePath = join(import.meta.dirname, '..', '..', '..', 'packages/sqlite_syntax/README.md');

const MUTATED_COUNT = 20_000;
// Higher than what stands around the repeated part of a statement takes of any limit.
const LOW_LIMIT = 70;
const COUNTS_BELOW_LIMIT = 25;
// The most a statement grows to. The default length of a statement is a billion bytes.
const MOST_COUNT = 100_000;
const SHOWN_FAULTS = 10;
const SHOWN_LENGTH = 400;
// Of the statements both refuse, the share for which SQLite may name another fault than parse does. It looks names up
// while it still parses, and so finds a wrong name before a wrong word behind it.
const MOST_OTHER_FAULTS = 0.01;

// What the statements of the corpus name.
const schemaStatements = [
  'CREATE TABLE t(a, b, c)',
  'CREATE TABLE u(x, y)',
  'CREATE TABLE "order"("group", "a b")',
  'CREATE INDEX i ON t(a)',
  'CREATE VIEW w AS SELECT a, b FROM t',
  'CREATE TRIGGER r AFTER INSERT ON t BEGIN SELECT 1; END',
];

const loadRefusalTables = async () =>
{
  return parseRefusalTables(await readFile(readmePath, 'utf8'));
};

const decodeHex = (hex) =>
{
  return Buffer.from(hex, 'hex').toString();
};

const hexToStatement = (hex) =>
{
  return Buffer.from(hex, 'hex').toString('latin1');
};

const statementToHex = (statement) =>
{
  return Buffer.from(statement, 'latin1').toString('hex');
};

// The value of a command that cannot fail.
const askForValue = async (syntax, command) =>
{
  const [status, value] = (await syntax.ask(command)).split(' ');
  assert.equal(status, 'ok', `the answer to "${command}"`);

  return value;
};

// Each statement of tests/src/sqlite_syntax/corpus.rt with the message it is refused with, or null.
const askForCorpus = async (syntax) =>
{
  const value = await askForValue(syntax, 'corpus');

  return value.split(';').map((row) =>
  {
    const [statement, message] = row.split(':');

    return { statement: hexToStatement(statement), message: message === '-' ? null : decodeHex(message) };
  });
};

// The rows of tests/src/sqlite_syntax/limits.rt: statements that grow past a limit. limitName is the name of the limit
// in the shell, or null for one no setting changes, and defaultValue what it is for parse without a setting.
const askForGrowths = async (syntax) =>
{
  const value = await askForValue(syntax, 'growths');

  return value.split(';').map((row, i) =>
  {
    const [limitName, defaultValue, message] = row.split(':');

    return {
      index: i,
      limitName: limitName === '-' ? null : limitName,
      defaultValue: Number(defaultValue),
      message: decodeHex(message),
    };
  });
};

const openSession = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, '.open :memory:\n.mode list\n.explain off', '');
  await expectAnswer(sqlite, `${schemaStatements.join(';\n')};`, '');

  return {
    restartSteps: bench.restartSteps,
    sqlite: sqlite,
    syntax: bench.startSyntax(),
    refusalTables: await loadRefusalTables(),
  };
};

const askSqlite = async (session, question) =>
{
  return question.parseAnswer(`${await session.sqlite.ask(question.command)}\n`);
};

// limit is { name, value }, or null for the default of every limit.
const askParser = async (session, statement, limit) =>
{
  const limitWords = limit === null ? [] : [limit.name, limit.value];
  const answer = await session.syntax.ask(['parse', statementToHex(statement), ...limitWords].join(' '));
  const [status, state, ...words] = answer.split(' ');
  assert.equal(status, 'ok', `what the printer gives for ${decodeStatement(statement)} is refused: ${answer}`);

  if (state === 'refused')
  {
    const [offset, message] = words;
    const place = formatErrorPlace(statement, offset === '-' ? null : Number(offset));

    return { isTaken: false, message: normalizeShownText(decodeHex(message)), place: place };
  }

  assert.equal(state, 'taken', `no statement in ${decodeStatement(statement)}`);
  const [tail, printed, sameness, schemaText] = words;

  return {
    isTaken: true,
    tail: Number(tail),
    printed: hexToStatement(printed),
    isPrintedSame: sameness === 'same',
    schemaText: schemaText === '-' ? null : schemaText,
  };
};

// Both programs get the statement with EXPLAIN before it, so that sqlite3 does not run it, but for a CREATE statement,
// whose text in the schema table counts. What stands behind the statement would run too, so it is cut off.
const parseStatement = async (session, statement, limit) =>
{
  const created = /^create\b/iu.test(statement) ? await askParser(session, statement, limit) : null;
  const hasSchemaText = created !== null && created.isTaken && created.schemaText !== null;
  const asked = hasSchemaText || /^explain\b/iu.test(statement) ? statement : `EXPLAIN ${statement}`;
  const parserAnswer = hasSchemaText ? created : await askParser(session, asked, limit);

  return {
    text: parserAnswer.isTaken ? asked.slice(0, parserAnswer.tail) : asked,
    hasSchemaText: hasSchemaText,
    parserAnswer: parserAnswer,
  };
};

const buildQuestion = (parsed, text) =>
{
  return parsed.hasSchemaText ? buildCreateQuestion(text) : buildStatementQuestion(text);
};

const formatAnswer = (answer) =>
{
  return answer.isTaken ? 'takes it' : `${answer.message}${answer.place}`;
};

const describeFault = (parsed, sqliteAnswer, reason) =>
{
  return [
    reason,
    decodeStatement(parsed.text).slice(0, SHOWN_LENGTH),
    `parse: ${formatAnswer(parsed.parserAnswer).slice(0, SHOWN_LENGTH)}`,
    `sqlite3: ${formatAnswer(sqliteAnswer).slice(0, SHOWN_LENGTH)}`,
  ].join('\n');
};

const isInSchema = (parsed, sqliteAnswer) =>
{
  return parsed.hasSchemaText && sqliteAnswer.isTaken && sqliteAnswer.schemaTexts.length > schemaStatements.length;
};

const findPrintFaults = async (session, parsed, sqliteAnswer) =>
{
  if (!parsed.parserAnswer.isTaken)
  {
    return [];
  }

  const { printed, isPrintedSame } = parsed.parserAnswer;
  const printedAnswer = await askSqlite(session, buildQuestion(parsed, printed));
  const shown = decodeStatement(printed);

  return [
    ...(isPrintedSame ? [] : [`its print gives another tree: ${shown}`]),
    ...(printedAnswer.isTaken === sqliteAnswer.isTaken
      ? []
      : [`sqlite3 judges its print in another way: ${shown}: ${formatAnswer(printedAnswer)}`]),
  ];
};

const findSchemaTextFaults = (parsed, sqliteAnswer) =>
{
  const { schemaText } = parsed.parserAnswer;

  return isInSchema(parsed, sqliteAnswer) && !sqliteAnswer.schemaTexts.includes(schemaText)
    ? [`the schema table holds another text than ${decodeHex(schemaText)}`]
    : [];
};

// Whether both programs find the text complete. The shell reads it by lines, so for it the last line has an end too.
const findCompletenessFaults = async (session, text) =>
{
  const question = buildCompletenessQuestion(text);

  if (question === null)
  {
    return [];
  }

  const isComplete = await askSqlite(session, question);
  const answer = await askForValue(session.syntax, `is_complete ${statementToHex(`${text}\n`)}`);

  return answer === `${isComplete}` ? [] : [`is_complete is not ${isComplete}, as sqlite3 has it`];
};

// What both programs say of a statement, with the verdict and each fault as a text.
const judgeStatement = async (session, statement, limit = null) =>
{
  const parsed = await parseStatement(session, normalizeLineEnds(statement), limit);
  const sqliteAnswer = await askSqlite(session, buildQuestion(parsed, parsed.text));
  const { verdict, reason } = judgeAnswers(session.refusalTables, parsed.parserAnswer, sqliteAnswer);
  const reasons = [
    ...(verdict === 'fault' ? [reason] : []),
    ...(await findPrintFaults(session, parsed, sqliteAnswer)),
    ...findSchemaTextFaults(parsed, sqliteAnswer),
    ...(await findCompletenessFaults(session, parsed.text)),
  ];

  return {
    verdict: verdict,
    parserAnswer: parsed.parserAnswer,
    sqliteAnswer: sqliteAnswer,
    hasSchemaText: parsed.hasSchemaText,
    isInSchema: isInSchema(parsed, sqliteAnswer),
    faults: reasons.map((entry) => describeFault(parsed, sqliteAnswer, entry)),
  };
};

const expectNoFaults = (judgements) =>
{
  const faults = judgements.flatMap((judgement) => judgement.faults);
  assert.equal(faults.length, 0, `${faults.length} faults:\n\n${faults.slice(0, SHOWN_FAULTS).join('\n\n')}`);
};

// seedStep is the step that says where the statements come from.
const checkStatements = async (session, statements, seedStep) =>
{
  const judgements = [];

  for (const [i, statement] of statements.entries())
  {
    session.restartSteps(seedStep, `statement ${i}`);
    judgements.push(await judgeStatement(session, statement));
  }

  // Each fault names its statement, so the commands of the last one say nothing more.
  session.restartSteps(seedStep);
  expectNoFaults(judgements);
  const countVerdict = (verdict) => judgements.filter((judgement) => judgement.verdict === verdict).length;
  const otherFaultCount = countVerdict('refused for another fault');
  const refusedCount = otherFaultCount + countVerdict('refused');
  assert.ok(
    otherFaultCount <= MOST_OTHER_FAULTS * refusedCount,
    `sqlite3 names another fault than parse for ${otherFaultCount} of ${refusedCount} refused statements`,
  );

  return judgements;
};

const checkCorpus = async (bench) =>
{
  const session = await openSession(bench);
  const corpus = await askForCorpus(session.syntax);
  const judgements = await checkStatements(session, corpus.map((entry) => entry.statement), 'the corpus');
  const creations = judgements.filter((judgement) => judgement.hasSchemaText);
  const createdCount = creations.filter((judgement) => judgement.isInSchema).length;
  assert.ok(
    createdCount > creations.length / 2,
    `only ${createdCount} of ${creations.length} CREATE statements ran, so few texts of the schema table are compared`,
  );
};

const checkMutatedStatements = async (bench, seed) =>
{
  const session = await openSession(bench);
  const corpus = await askForCorpus(session.syntax);
  const source = createMutationSource(corpus.map((entry) => entry.statement));
  const random = createRandom(seed);
  const statements = Array.from({ length: MUTATED_COUNT }, () =>
    joinLinesBehindSemicolon(buildMutatedStatement(random, source)),
  );
  await checkStatements(session, statements, `seed ${seed}`);
};

// The statements around a limit of value: both programs refuse the last ones for it, and take the ones before.
const checkLimit = async (session, growth, value, limit) =>
{
  const subject = `a limit of ${value}, past which stands "${growth.message}"`;
  const limitedPrograms = [];

  for (let count = value - COUNTS_BELOW_LIMIT; count <= value + 1; count += 1)
  {
    const statement = hexToStatement(await askForValue(session.syntax, `growth ${growth.index} ${count}`));
    const judgement = await judgeStatement(session, statement, limit);
    expectNoFaults([judgement]);
    const { parserAnswer, sqliteAnswer } = judgement;
    const programs = findLimitedPrograms(session.refusalTables, growth.message, parserAnswer, sqliteAnswer);
    assert.ok(['both', 'neither'].includes(programs), `${programs} keeps to ${subject} for the count ${count}`);
    limitedPrograms.push(programs);
  }

  assert.equal(limitedPrograms[0], 'neither', `a statement below ${subject}`);
  assert.equal(limitedPrograms.at(-1), 'both', `a statement past ${subject}`);
};

const askForSqliteLimit = async (sqlite, limitName) =>
{
  return Number((await sqlite.ask(`.limit ${limitName}`)).trim().split(/\s+/u).at(-1));
};

// Each limit in a session of its own, whose other limits are the defaults.
const checkGrowth = async (bench, growth) =>
{
  const { limitName, defaultValue, message } = growth;

  if (limitName !== null)
  {
    bench.restartSteps(`the limit ${limitName} of ${LOW_LIMIT}, "${message}"`);
    const session = await openSession(bench);
    assert.equal(defaultValue, await askForSqliteLimit(session.sqlite, limitName), `the default of ${limitName}`);
    await session.sqlite.ask(`.limit ${limitName} ${LOW_LIMIT}`);
    await checkLimit(session, growth, LOW_LIMIT, { name: limitName, value: LOW_LIMIT });
  }

  if (defaultValue <= MOST_COUNT)
  {
    bench.restartSteps(`the default ${defaultValue}, "${message}"`);
    await checkLimit(await openSession(bench), growth, defaultValue, null);
  }
};

const checkLimits = async (bench) =>
{
  for (const growth of await askForGrowths(bench.startSyntax()))
  {
    await checkGrowth(bench, growth);
  }
};

const checkRefusalTable = async (bench) =>
{
  const { ofParser } = await loadRefusalTables();
  const syntax = bench.startSyntax();
  const entries = [...(await askForCorpus(syntax)), ...(await askForGrowths(syntax))];
  const messages = entries.map((entry) => entry.message).filter((message) => message !== null);
  const unlistedMessages = messages.filter((message) => findRefusal(ofParser, message) === null);
  assert.deepEqual(unlistedMessages, [], 'messages without a row in the README of sqlite_syntax');
  const unmatchedRows = ofParser.filter((refusal) => !messages.some((message) => refusal.pattern.test(message)));
  assert.deepEqual(
    unmatchedRows.map((refusal) => refusal.message),
    [],
    'rows in the README of sqlite_syntax without a statement in the corpus or past a limit',
  );
};

export const syntaxCases = [
  { name: 'syntax: every message of parse has a statement that is refused with it', run: checkRefusalTable },
  { name: 'syntax: the statements of the corpus', run: checkCorpus },
  { name: 'syntax: statements around each limit', run: checkLimits },
  ...[0, 1, 2, 3].map((seed) => ({
    name: `syntax: ${MUTATED_COUNT} mutated statements, seed ${seed}`,
    run: (bench) => checkMutatedStatements(bench, seed),
  })),
];
