import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { expectAnswer } from '../bench.mjs';
import { createRandom } from '../random.mjs';
import { findRefusal, judgeAnswers, parseRefusalTable } from '../refusals.mjs';
import { statementLimits } from '../statement-limits.mjs';
import {
  buildCompletenessQuestion,
  buildCreateQuestion,
  buildStatementQuestion,
  formatErrorPlace,
  formatShellFile,
  joinLinesBehindSemicolon,
  normalizeLineEnds,
  normalizeShownText,
  parseShellAnswers,
} from '../statement-shell.mjs';
import { buildMutatedStatement, createMutationSource, decodeStatement, parseCorpus } from '../statements.mjs';

const rootFolder = join(import.meta.dirname, '..', '..', '..');

const MUTATED_COUNT = 20_000;
const BATCH_SIZE = 250;
// More than what stands around the repeated part of a statement takes of a limit.
const COUNTS_BELOW_LIMIT = 25;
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

const loadCorpus = async () =>
{
  return parseCorpus(await readFile(join(rootFolder, 'tests/src/sqlite_syntax/corpus.rt'), 'latin1'));
};

const loadRefusals = async () =>
{
  return parseRefusalTable(await readFile(join(rootFolder, 'packages/sqlite_syntax/README.md'), 'utf8'));
};

const toHex = (statement) =>
{
  return Buffer.from(statement, 'latin1').toString('hex');
};

const openSession = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, '.open :memory:\n.mode list\n.explain off', '');
  await expectAnswer(sqlite, `${schemaStatements.join(';\n')};`, '');

  return {
    steps: bench.steps,
    sqlite: sqlite,
    syntax: bench.startSyntax(),
    shellFilePath: join(dirname(bench.databasePath), 'questions.sql'),
    refusals: await loadRefusals(),
  };
};

const askSqlite = async (session, questions) =>
{
  await writeFile(session.shellFilePath, formatShellFile(questions));

  return parseShellAnswers(questions, await session.sqlite.ask(`.read ${session.shellFilePath}`));
};

// limit is { name, value }, or null for the default of every limit.
const askParser = async (session, statement, limit) =>
{
  const limitWords = limit === null ? [] : [limit.name, limit.value];
  const answer = await session.syntax.ask(['parse', toHex(statement), ...limitWords].join(' '));
  const [status, state, ...words] = answer.split(' ');
  assert.equal(status, 'ok', `what the printer gives for ${decodeStatement(statement)} is refused: ${answer}`);

  if (state === 'refused')
  {
    const [offset, message] = words;
    const place = formatErrorPlace(statement, offset === '-' ? null : Number(offset));

    return { isTaken: false, message: normalizeShownText(Buffer.from(message, 'hex').toString()), place: place };
  }

  assert.equal(state, 'taken', `no statement in ${decodeStatement(statement)}`);
  const [tail, printed, sameness, schemaText] = words;

  return {
    isTaken: true,
    tail: Number(tail),
    printed: Buffer.from(printed, 'hex').toString('latin1'),
    isPrintedSame: sameness === 'same',
    schemaText: schemaText === '-' ? null : schemaText,
  };
};

// Both programs get the statement with EXPLAIN before it, so that sqlite3 does not run it, but for a CREATE statement,
// whose text in the schema table counts. What stands behind the statement would run too, so it is cut off.
const parseStatement = async (session, statement, limit) =>
{
  const created = /^create\b/iu.test(statement) ? await askParser(session, statement, limit) : null;
  const isCreated = created !== null && created.isTaken && created.schemaText !== null;
  const asked = isCreated || /^explain\b/iu.test(statement) ? statement : `EXPLAIN ${statement}`;
  const parserAnswer = isCreated ? created : await askParser(session, asked, limit);

  return {
    text: parserAnswer.isTaken ? asked.slice(0, parserAnswer.tail) : asked,
    isCreated: isCreated,
    parserAnswer: parserAnswer,
  };
};

const buildQuestion = (parsed, text) =>
{
  return parsed.isCreated ? buildCreateQuestion(text) : buildStatementQuestion(text);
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

const wasCreated = (parsed, sqliteAnswer) =>
{
  return parsed.isCreated && sqliteAnswer.isTaken && sqliteAnswer.schemaTexts.length > schemaStatements.length;
};

// printedAnswer is what sqlite3 says of the text the printer gives, or null where parse refuses the statement.
const findPrintFaults = (parsed, sqliteAnswer, printedAnswer) =>
{
  if (printedAnswer === null)
  {
    return [];
  }

  const { printed, isPrintedSame } = parsed.parserAnswer;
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

  return wasCreated(parsed, sqliteAnswer) && !sqliteAnswer.schemaTexts.includes(schemaText)
    ? [`the schema table holds another text than ${Buffer.from(schemaText, 'hex').toString()}`]
    : [];
};

// Whether both programs find the text complete. The shell reads it by lines, so for it the last line has an end too.
const findCompletenessFaults = async (session, texts) =>
{
  const sqliteAnswers = await askSqlite(session, texts.map(buildCompletenessQuestion));
  const faults = [];

  for (const [i, text] of texts.entries())
  {
    const isComplete = sqliteAnswers[i];

    if (isComplete !== null && (await session.syntax.ask(`is_complete ${toHex(`${text}\n`)}`)) !== `ok ${isComplete}`)
    {
      const shown = decodeStatement(text).slice(0, SHOWN_LENGTH);
      faults.push(`is_complete is not ${isComplete}, as sqlite3 has it\n${shown}`);
    }
  }

  return faults;
};

// The faults of a batch of statements, each a text, and a judgement per statement: its verdict, the message of parse or
// null, whether it has a text for the schema table, and whether sqlite3 created what it says.
const judgeStatements = async (session, statements, limit = null) =>
{
  const parsedStatements = [];

  for (const statement of statements)
  {
    parsedStatements.push(await parseStatement(session, normalizeLineEnds(statement), limit));
  }

  const takenStatements = parsedStatements.filter((parsed) => parsed.parserAnswer.isTaken);
  const answers = await askSqlite(session, [
    ...parsedStatements.map((parsed) => buildQuestion(parsed, parsed.text)),
    ...takenStatements.map((parsed) => buildQuestion(parsed, parsed.parserAnswer.printed)),
  ]);
  const printedAnswers = new Map(takenStatements.map((parsed, i) => [parsed, answers[parsedStatements.length + i]]));

  const judgements = parsedStatements.map((parsed, i) =>
  {
    const { verdict, reason } = judgeAnswers(session.refusals, parsed.parserAnswer, answers[i]);
    const reasons = [
      ...(verdict === 'fault' ? [reason] : []),
      ...findPrintFaults(parsed, answers[i], printedAnswers.get(parsed) ?? null),
      ...findSchemaTextFaults(parsed, answers[i]),
    ];

    return {
      verdict: verdict,
      message: parsed.parserAnswer.isTaken ? null : parsed.parserAnswer.message,
      hasSchemaText: parsed.isCreated,
      wasCreated: wasCreated(parsed, answers[i]),
      faults: reasons.map((entry) => describeFault(parsed, answers[i], entry)),
    };
  });

  return {
    judgements: judgements,
    faults: [
      ...judgements.flatMap((judgement) => judgement.faults),
      ...(await findCompletenessFaults(
        session,
        parsedStatements.map((parsed) => parsed.text),
      )),
    ],
  };
};

const expectNoFaults = (faults) =>
{
  assert.equal(faults.length, 0, `${faults.length} faults:\n\n${faults.slice(0, SHOWN_FAULTS).join('\n\n')}`);
};

// seedStep is the step that says where the statements come from.
const checkStatements = async (session, statements, seedStep) =>
{
  const judgements = [];
  const faults = [];

  for (let start = 0; start < statements.length; start += BATCH_SIZE)
  {
    const batch = statements.slice(start, start + BATCH_SIZE);
    // The steps of the batches before are thousands and led to no failure.
    session.steps.splice(0, session.steps.length, seedStep, `statements ${start} to ${start + batch.length - 1}`);
    const judged = await judgeStatements(session, batch);
    judgements.push(...judged.judgements);
    faults.push(...judged.faults);
  }

  // Each fault names its statement, so the commands of the last batch say nothing more.
  session.steps.splice(0, session.steps.length, seedStep);
  expectNoFaults(faults);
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
  const corpus = await loadCorpus();
  const session = await openSession(bench);
  const judgements = await checkStatements(session, corpus.map((entry) => entry.statement), 'the corpus');
  const creations = judgements.filter((judgement) => judgement.hasSchemaText);
  const createdCount = creations.filter((judgement) => judgement.wasCreated).length;
  assert.ok(
    createdCount > creations.length / 2,
    `only ${createdCount} of ${creations.length} CREATE statements ran, so few texts of the schema table are compared`,
  );
};

const checkMutatedStatements = async (bench, seed) =>
{
  const corpus = await loadCorpus();
  const source = createMutationSource(corpus.map((entry) => entry.statement));
  const random = createRandom(seed);
  const statements = Array.from({ length: MUTATED_COUNT }, () =>
    joinLinesBehindSemicolon(buildMutatedStatement(random, source)),
  );
  await checkStatements(await openSession(bench), statements, `seed ${seed}`);
};

// The statements around a limit: the last is refused for it, and one before is taken.
const checkLimit = async (session, statementLimit, value) =>
{
  const { message, limit, buildStatement } = statementLimit;
  const firstCount = value - COUNTS_BELOW_LIMIT;
  const statements = Array.from({ length: COUNTS_BELOW_LIMIT + 2 }, (_, i) => buildStatement(firstCount + i));

  if (limit !== null)
  {
    await session.sqlite.ask(`.limit ${limit} ${value}`);
  }

  const { judgements, faults } = await judgeStatements(
    session,
    statements,
    limit === null ? null : { name: limit, value: value },
  );
  expectNoFaults(faults);
  const rows = judgements.map((judgement) =>
    judgement.message === null ? 'taken' : findRefusal(session.refusals, judgement.message).message,
  );
  assert.equal(rows.at(-1), message, `the refusal of a statement past the limit ${limit} of ${value}`);
  assert.ok(rows.includes('taken'), `no statement below the limit ${limit} of ${value} is taken`);
};

const checkLimits = async (bench) =>
{
  for (const statementLimit of statementLimits)
  {
    for (const value of statementLimit.values)
    {
      bench.steps.splice(0, bench.steps.length, `the limit ${statementLimit.limit} of ${value}`);
      // A session of its own, whose other limits are the defaults.
      await checkLimit(await openSession(bench), statementLimit, value);
    }
  }
};

const checkRefusalTable = async () =>
{
  const refusals = await loadRefusals();
  const messages = (await loadCorpus()).map((entry) => entry.message).filter((message) => message !== null);
  const limitMessages = statementLimits.map((statementLimit) => statementLimit.message);
  const unlistedMessages = messages.filter((message) => findRefusal(refusals, message) === null);
  assert.deepEqual(unlistedMessages, [], 'messages of the corpus without a row in the README of sqlite_syntax');
  const unmatchedRows = refusals.filter(
    (refusal) =>
      !limitMessages.includes(refusal.message) && !messages.some((message) => refusal.pattern.test(message)),
  );
  assert.deepEqual(
    unmatchedRows.map((refusal) => refusal.message),
    [],
    'rows in the README of sqlite_syntax without a statement in the corpus',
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
