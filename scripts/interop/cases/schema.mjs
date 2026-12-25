import assert from 'node:assert/strict';

import { askForValue } from '../bench.mjs';
import { encodings } from '../layouts.mjs';
import { buildFaultyStatements, faultyTargets } from '../schema/fault-pairs.mjs';
import { findRowDifferences } from '../schema/row-differences.mjs';
import { openSchemaSession, setSchema } from '../schema/sessions.mjs';
import { judgeStatementAnswers } from '../schema/statement-differences.mjs';
import { buildRowDamage, parseStoredRow, storedRowsQuery } from '../schema/stored-rows.mjs';
import {
  askPackage, askSqlite, compareAnswers, expectSameVerdicts, formatAnswers, loadRows, pickTexts,
} from '../syntax/judging.mjs';
import { buildMutatedStatement, createMutationSource } from '../syntax/mutations.mjs';
import {
  buildRunQuestion, formatHeredoc, hexToStatement, joinLinesBehindSemicolon, statementToHex,
} from '../syntax/questions.mjs';
import { createSeedCases } from '../topics.mjs';
import { decodeText, formatRow, toSqlLiteral, toWordsSql } from '../values.mjs';

const DATABASE_NAME = 'test.db';
const SCHEMA_COUNT = 1000;
const STATEMENTS_PER_SCHEMA = 14;
// The fewest objects a schema has on average, so that the comparison is one of schemas and not of refusals.
const FEWEST_OBJECTS = 4;
// Of the damaged schemas, the smallest share that is read, and that is refused.
const FEWEST_OF_A_KIND = 0.1;
// Of the damaged schemas both refuse, the share for which SQLite may name another fault than the package. It looks names
// up while it still parses, and so finds a wrong name before a wrong word behind it.
const MOST_OTHER_FAULTS = 0.015;

// The module of the test program does not look at the tables behind its own.
const moduleFaultPattern = /vtable constructor failed: |invalid fts5 file format /u;
const moduleStatement = 'CREATE VIRTUAL TABLE f USING fts5(a, b)';
// A row that no statement writes, since sqlite3 creates no table of a module it does not have.
const missingModuleInsert =
  "INSERT INTO sqlite_schema VALUES('table', 'm', 'm', 0, 'CREATE VIRTUAL TABLE m USING nope(a, b)');";

const pragmaColumns = {
  table_list: ['schema', 'name', 'type', 'ncol', 'wr', 'strict'],
  table_xinfo: ['cid', 'name', 'type', '"notnull"', 'dflt_value', 'pk', 'hidden'],
  index_list: ['seq', 'name', '"unique"', 'origin', 'partial'],
  index_xinfo: ['seqno', 'cid', 'name', '"desc"', 'coll', 'key'],
  foreign_key_list: ['id', 'seq', '"table"', '"from"', '"to"', 'on_update', 'on_delete', '"match"'],
};

const openSession = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const creations = (await askForValue(session.schema, 'creations')).split(';').map(hexToStatement);

  return { ...session, creations: creations, source: createMutationSource(creations) };
};

const toKindRank = (statement) =>
{
  const [, kind] = /^create\s+(?:temp\s+|temporary\s+|unique\s+|virtual\s+)?(\w+)/iu.exec(statement) ?? [];

  return ['view', 'table'].indexOf(kind?.toLowerCase());
};

// The statements of one schema, the tables first, since an index or a trigger needs one. Most of them have changes.
const pickStatements = (random, session) =>
{
  const picked = Array.from({ length: STATEMENTS_PER_SCHEMA }, () =>
    random.pickBelow(3) === 0 ? random.pickFrom(session.creations) : buildMutatedStatement(random, session.source),
  );

  return picked.toSorted((left, right) => toKindRank(right) - toKindRank(left)).map(joinLinesBehindSemicolon);
};

// Has sqlite3 write a file with what it takes of the statements, and open it anew.
const writeSchema = async (session, statements, layout) =>
{
  const commands = [
    `.open --new ${DATABASE_NAME}`,
    `.dbconfig legacy_file_format ${layout.isLegacyFormat ? 'on' : 'off'}`,
    `PRAGMA encoding = '${layout.encoding}';`,
    'PRAGMA synchronous = OFF;',
    // The table many of the statements are about. Outside of the transaction, which a statement can end with a ROLLBACK,
    // so that the file has an encoding in any case.
    'CREATE TABLE base(a, b);',
    'BEGIN;',
    ...statements.map((statement) => formatHeredoc([statement])),
    'COMMIT;',
    `.open ${DATABASE_NAME}`,
  ];
  await session.sqlite.ask(commands.join('\n'));
};

const changeStoredRows = async (session, statements) =>
{
  await session.sqlite.ask(
    [
      '.dbconfig defensive off',
      'PRAGMA writable_schema = ON;',
      'PRAGMA synchronous = OFF;',
      ...statements,
      `.open ${DATABASE_NAME}`,
    ].join('\n'),
  );
};

// What both programs say of the schema: whether they read it, and why not. The shell takes no name in double quotes for a
// string unless it is told to.
const readSchema = async (session) =>
{
  await session.sqlite.ask('.dbconfig dqs_dml on');
  const packageAnswer = await askPackage(session.schema, `read ${DATABASE_NAME}`, { statement: '', state: 'read' });
  const sqliteAnswer = await askSqlite(session, buildRunQuestion('SELECT 1 FROM sqlite_schema WHERE 0'));

  return { sqliteAnswer: sqliteAnswer, packageAnswer: packageAnswer };
};

const askPackageForPragma = async (session, pragma, argument) =>
{
  const answer = await askPackage(session.schema, `pragma ${pragma} ${argument}`, { statement: '', state: 'rows' });

  return answer.isTaken ? { isTaken: true, rows: answer.words[0].split(';').filter((row) => row !== '') } : answer;
};

// The rows of a pragma from both programs. The argument is a word, 'null' for none.
const askForPragma = async (session, pragma, argument) =>
{
  const source =
    argument === 'null' ? `pragma_${pragma} WHERE schema = 'main'` : `pragma_${pragma}(${toSqlLiteral(argument)}, 'main')`;
  const query = `SELECT ${toWordsSql(pragmaColumns[pragma])} FROM ${source}`;
  const sqliteAnswer = await askSqlite(session, buildRunQuestion(query));
  const packageAnswer = await askPackageForPragma(session, pragma, argument);

  return { sqliteAnswer: sqliteAnswer, packageAnswer: packageAnswer };
};

const isModuleFault = (answer) =>
{
  return !answer.isTaken && moduleFaultPattern.test(answer.message);
};

const findAnswerDifferences = (subject, { sqliteAnswer, packageAnswer }, encoding) =>
{
  if (sqliteAnswer.isTaken && packageAnswer.isTaken)
  {
    return findRowDifferences(subject, { sqliteRows: sqliteAnswer.rows, packageRows: packageAnswer.rows }, encoding);
  }

  // Of a taken one there is no message.
  return isModuleFault(sqliteAnswer) || sqliteAnswer.message === packageAnswer.message
    ? []
    : [[subject, ...formatAnswers(sqliteAnswer, packageAnswer)].join('\n')];
};

const sortRows = (answer) =>
{
  return answer.isTaken ? { ...answer, rows: answer.rows.toSorted() } : answer;
};

const pickColumn = (answer, place) =>
{
  return answer.isTaken ? answer.rows.map((row) => row.split(',')[place]) : [];
};

// Each pragma of each table and each index of a schema both programs read. sqlite3 has the rows of table_list in the
// order of a hash table, and counts the columns of a view only once something asked for them.
const findPragmaDifferences = async (session, encoding) =>
{
  const differences = [];

  const comparePragma = async (pragma, argument) =>
  {
    const answers = await askForPragma(session, pragma, argument);
    differences.push(...findAnswerDifferences(`${pragma} ${decodeText(argument, encoding)}`, answers, encoding));

    return answers.sqliteAnswer;
  };

  const listed = await askForPragma(session, 'table_list', 'null');

  for (const table of pickColumn(listed.sqliteAnswer, 1))
  {
    await comparePragma('table_xinfo', table);
    await comparePragma('foreign_key_list', table);
    await comparePragma('index_xinfo', table);
    const indexes = pickColumn(await comparePragma('index_list', table), 1);

    for (const index of indexes)
    {
      await comparePragma('index_xinfo', index);
    }
  }

  const { sqliteAnswer, packageAnswer } = await askForPragma(session, 'table_list', 'null');
  const sorted = { sqliteAnswer: sortRows(sqliteAnswer), packageAnswer: sortRows(packageAnswer) };

  return [...differences, ...findAnswerDifferences('table_list', sorted, encoding)];
};

// The verdict of compareAnswers with lines that show it. A schema that both programs read has to have the same pragmas.
const judgeSchema = async (session, encoding) =>
{
  const { sqliteAnswer, packageAnswer } = await readSchema(session);

  if (isModuleFault(sqliteAnswer))
  {
    return { verdict: 'refused', lines: [] };
  }

  const { verdict, reasons } = compareAnswers(sqliteAnswer, packageAnswer, () =>
    packageAnswer.isTaken ? 'only sqlite3 refuses it' : null,
  );
  const differences = verdict === 'taken' ? await findPragmaDifferences(session, encoding) : [];

  return {
    verdict: differences.length > 0 ? 'fault' : verdict,
    lines: [...reasons, ...formatAnswers(sqliteAnswer, packageAnswer), ...differences],
  };
};

const pickLayout = (random) =>
{
  return { encoding: random.pickFrom(encodings), isLegacyFormat: random.pickBelow(4) === 0 };
};

// The judgements of the schemas that writeNext has written to the file, each with the text of what is in it.
// writeNext takes the session, the source of random numbers, and the layout, and gives what it wrote as lines.
const judgeSchemas = async (bench, { seed, random }, writeNext) =>
{
  const session = await openSession(bench);
  const judgements = [];

  for (let i = 0; i < SCHEMA_COUNT; i += 1)
  {
    session.restartSteps(`seed ${seed}`, `schema ${i}`);
    const layout = pickLayout(random);
    const written = await writeNext(session, random, layout);
    const { verdict, lines } = await judgeSchema(session, layout.encoding);
    const text = [`schema ${i} in ${layout.encoding}`, ...written, ...lines].join('\n');
    judgements.push({ verdict: verdict, writtenCount: written.length, text: text });
  }

  session.restartSteps(`seed ${seed}`);
  expectSameVerdicts(judgements, MOST_OTHER_FAULTS);

  return judgements;
};

const writeSoundSchema = async (session, random, layout) =>
{
  const statements = pickStatements(random, session);
  await writeSchema(session, random.pickBelow(8) === 0 ? [moduleStatement, ...statements] : statements, layout);

  return (await loadRows(session, storedRowsQuery)).map((row) => formatRow(row, layout.encoding));
};

const writeDamagedSchema = async (session, random, layout) =>
{
  await writeSchema(session, pickStatements(random, session), layout);
  await changeStoredRows(session, random.pickBelow(8) === 0 ? [missingModuleInsert] : []);
  const rows = await loadRows(session, storedRowsQuery);
  const params = { rows: rows.map(parseStoredRow), encoding: layout.encoding, source: session.source };
  const damages = Array.from({ length: 1 + random.pickBelow(2) }, () => buildRowDamage(random, params));
  await changeStoredRows(session, damages);

  return [...rows.map((row) => formatRow(row, layout.encoding)), ...damages];
};

const checkSoundSchemas = async (bench, seedParams) =>
{
  const judgements = await judgeSchemas(bench, seedParams, writeSoundSchema);
  assert.equal(pickTexts(judgements, 'taken').length, SCHEMA_COUNT, 'the schemas that sqlite3 wrote and reads');
  const objectCount = judgements.reduce((count, judgement) => count + judgement.writtenCount, 0);
  assert.ok(objectCount >= FEWEST_OBJECTS * SCHEMA_COUNT, `only ${objectCount} objects in ${SCHEMA_COUNT} schemas`);
};

const checkDamagedSchemas = async (bench, seedParams) =>
{
  const judgements = await judgeSchemas(bench, seedParams, writeDamagedSchema);
  const readCount = pickTexts(judgements, 'taken').length;
  const refusedCount = judgements.length - readCount;
  assert.ok(
    Math.min(readCount, refusedCount) >= FEWEST_OF_A_KIND * judgements.length,
    `${readCount} schemas are read and ${refusedCount} refused, so one of both is hardly compared`,
  );
};

// Which of two faults a statement that changes rows ends with, and where in the text.
const checkFaultPairs = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const judgements = [];

  for (const { target, creations } of faultyTargets)
  {
    await setSchema(session, creations);

    for (const statement of buildFaultyStatements(target))
    {
      session.restartSteps(...creations);
      const command = `prepare ${statementToHex(statement)}`;
      const packageAnswer = await askPackage(session.schema, command, { statement: statement, state: 'taken' });
      const sqliteAnswer = await askSqlite(session, buildRunQuestion(statement));
      const texts = { schemaText: creations.join('\n'), statement: statement };
      const judgement = judgeStatementAnswers(session.plannerRefusals, texts, sqliteAnswer, packageAnswer);
      const lines = [...creations, statement, ...judgement.reasons, ...formatAnswers(sqliteAnswer, packageAnswer)];
      judgements.push({ verdict: judgement.verdict, text: lines.join('\n') });
    }
  }

  expectSameVerdicts(judgements, 0);
  assert.equal(pickTexts(judgements, 'refused').length, judgements.length, 'the statements that both refuse');
};

export const schemaCases = [
  { name: 'schema: the fault of two in a statement that changes rows', run: checkFaultPairs },
  ...createSeedCases(
    `schema: ${SCHEMA_COUNT} schemas that sqlite3 wrote, by its pragmas`,
    [0, 1],
    checkSoundSchemas,
  ),
  ...createSeedCases(`schema: ${SCHEMA_COUNT} schemas with damaged rows`, [2, 3], checkDamagedSchemas),
];
