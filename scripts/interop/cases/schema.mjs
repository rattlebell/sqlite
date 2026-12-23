import assert from 'node:assert/strict';

import { askForValue, expectAnswer } from '../bench.mjs';
import { encodings } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { buildRowDamage, formatStoredRow, parseStoredRow, storedRowsQuery } from '../schema/stored-rows.mjs';
import { buildMutatedStatement, createMutationSource } from '../syntax/mutations.mjs';
import {
  buildRowsQuestion,
  decodeHex,
  formatHeredoc,
  hexToStatement,
  joinLinesBehindSemicolon,
  normalizeShownText,
} from '../syntax/questions.mjs';
import { decodeText, encodeText, toSqlLiteral, toWordsSql } from '../values.mjs';

const DATABASE_NAME = 'test.db';
const SCHEMA_COUNT = 1000;
const STATEMENTS_PER_SCHEMA = 14;
const SHOWN_FAULTS = 6;
// The fewest objects a schema has on average, so that the comparison is one of schemas and not of refusals.
const FEWEST_OBJECTS = 4;
// Of the damaged schemas, the smallest share that is read, and that is refused.
const FEWEST_OF_A_KIND = 0.1;
// Of the damaged schemas both refuse, the share for which SQLite may name another fault than the package. It looks names
// up while it still parses, and so finds a wrong name before a wrong word behind it.
const MOST_OTHER_FAULTS = 0.015;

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

const askSqlite = async (session, question) =>
{
  return question.parseAnswer(`${await session.sqlite.ask(question.command)}\n`);
};

const openSession = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, '.mode list', '');
  const schema = bench.startSchema();
  const creations = (await askForValue(schema, 'creations')).split(';').map(hexToStatement);

  return {
    restartSteps: bench.restartSteps,
    sqlite: sqlite,
    schema: schema,
    creations: creations,
    source: createMutationSource(creations),
  };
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

const loadStoredRows = async (session) =>
{
  const answer = await askSqlite(session, buildRowsQuestion(storedRowsQuery));
  assert.ok(answer.isTaken, `sqlite3 does not read what it wrote: ${answer.message}`);

  return answer.rows.map(parseStoredRow);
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

// The package gives and takes each text in UTF-8, and sqlite3 in the encoding of the database. In a database in UTF-8 a
// name can hold bytes that are none.
const toStoredWord = (word, encoding) =>
{
  return encoding === 'UTF-8' || !word.startsWith('t:')
    ? word
    : encodeText(decodeHex(word.slice('t:'.length)), encoding);
};

const toPackageWord = (word, encoding) =>
{
  return encoding === 'UTF-8' || !word.startsWith('t:') ? word : encodeText(decodeText(word, encoding), 'UTF-8');
};

// What both programs say of the schema: whether they read it, and why not.
const readSchema = async (session) =>
{
  const answer = await askForValue(session.schema, `read ${DATABASE_NAME}`);
  const [state, message] = answer.split(' ');

  return {
    sqliteAnswer: await askSqlite(session, buildRowsQuestion('SELECT 1 FROM sqlite_schema WHERE 0')),
    packageAnswer:
      state === 'read' ? { isTaken: true } : { isTaken: false, message: normalizeShownText(decodeHex(message)) },
  };
};

// The rows of a pragma from both programs. The argument is a word whose text is in the encoding of the database, 'null'
// for none.
const askForPragma = async (session, pragma, argument, encoding) =>
{
  const source =
    argument === 'null' ? `pragma_${pragma} WHERE schema = 'main'` : `pragma_${pragma}(${toSqlLiteral(argument)}, 'main')`;
  const query = `SELECT ${toWordsSql(pragmaColumns[pragma])} FROM ${source}`;
  const sqliteAnswer = await askSqlite(session, buildRowsQuestion(query));
  const answer = await askForValue(session.schema, `pragma ${pragma} ${toPackageWord(argument, encoding)}`);
  const [state, value] = answer.split(' ');

  return {
    sqliteAnswer: sqliteAnswer,
    packageAnswer:
      state === 'rows'
        ? {
            isTaken: true,
            rows: value
              .split(';')
              .filter((row) => row !== '')
              .map((row) => row.split(',').map((word) => toStoredWord(word, encoding)).join(',')),
          }
        : { isTaken: false, message: normalizeShownText(decodeHex(value)) },
  };
};

const formatAnswer = (answer, encoding) =>
{
  if (!answer.isTaken)
  {
    return answer.message;
  }

  const formatWord = (word) => (word.startsWith('t:') ? decodeText(word, encoding) : word.replace(/^i:/u, ''));

  return (answer.rows ?? ['it is read']).map((row) => row.split(',').map(formatWord).join('|')).join('\n');
};

const findDifference = (subject, answers, encoding) =>
{
  const [sqliteText, packageText] = [answers.sqliteAnswer, answers.packageAnswer].map((answer) =>
    formatAnswer(answer, encoding),
  );

  // TODO(C): only until views are bound.
  if (packageText === 'not written yet' || /\|(?:view|virtual)\|/u.test(sqliteText)) return [];

  return sqliteText === packageText ? [] : [`${subject}\nsqlite3: ${sqliteText}\npackage: ${packageText}`];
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
    const answers = await askForPragma(session, pragma, argument, encoding);
    differences.push(...findDifference(`${pragma} ${decodeText(argument, encoding)}`, answers, encoding));

    return answers.sqliteAnswer;
  };

  const listed = await askForPragma(session, 'table_list', 'null', encoding);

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

  const { sqliteAnswer, packageAnswer } = await askForPragma(session, 'table_list', 'null', encoding);
  const sorted = { sqliteAnswer: sortRows(sqliteAnswer), packageAnswer: sortRows(packageAnswer) };

  return [...differences, ...findDifference('table_list', sorted, encoding)];
};

// The verdict is 'read' or 'refused' where both programs say the same, 'refused for another fault' where both refuse it,
// and else 'fault'.
const judgeSchema = async (session, encoding) =>
{
  const answers = await readSchema(session);
  const { sqliteAnswer, packageAnswer } = answers;

  if (sqliteAnswer.isTaken && packageAnswer.isTaken)
  {
    const differences = await findPragmaDifferences(session, encoding);

    return { verdict: differences.length === 0 ? 'read' : 'fault', differences: differences };
  }

  const differences = findDifference('the schema', answers, encoding);

  if (differences.length === 0)
  {
    return { verdict: 'refused', differences: [] };
  }

  const isRefusedByBoth = !sqliteAnswer.isTaken && !packageAnswer.isTaken;

  return { verdict: isRefusedByBoth ? 'refused for another fault' : 'fault', differences: differences };
};

const pickLayout = (random) =>
{
  return { encoding: random.pickFrom(encodings), isLegacyFormat: random.pickBelow(4) === 0 };
};

// The judgements of the schemas that writeNext has written to the file, each with the text of what is in it.
// writeNext takes the session, the source of random numbers, and the layout, and gives what it wrote as lines.
const judgeSchemas = async (bench, seed, writeNext) =>
{
  const session = await openSession(bench);
  const random = createRandom(seed);
  const judgements = [];

  for (let i = 0; i < SCHEMA_COUNT; i += 1)
  {
    session.restartSteps(`seed ${seed}`, `schema ${i}`);
    const layout = pickLayout(random);
    const written = await writeNext(session, random, layout);
    const { verdict, differences } = await judgeSchema(session, layout.encoding);
    const text = [`schema ${i} in ${layout.encoding}`, ...written, ...differences].join('\n');
    judgements.push({ verdict: verdict, writtenCount: written.length, text: text });
  }

  session.restartSteps(`seed ${seed}`);
  const faults = judgements.filter((judgement) => judgement.verdict === 'fault').map((judgement) => judgement.text);
  assert.equal(faults.length, 0, `${faults.length} faults:\n\n${faults.slice(0, SHOWN_FAULTS).join('\n\n')}`);

  return judgements;
};

const writeSoundSchema = async (session, random, layout) =>
{
  const statements = pickStatements(random, session);
  await writeSchema(session, random.pickBelow(8) === 0 ? [moduleStatement, ...statements] : statements, layout);

  return (await loadStoredRows(session)).map((row) => formatStoredRow(row, layout.encoding));
};

const writeDamagedSchema = async (session, random, layout) =>
{
  await writeSchema(session, pickStatements(random, session), layout);
  await changeStoredRows(session, random.pickBelow(8) === 0 ? [missingModuleInsert] : []);
  const rows = await loadStoredRows(session);
  const params = { rows: rows, encoding: layout.encoding, source: session.source };
  const damages = Array.from({ length: 1 + random.pickBelow(2) }, () => buildRowDamage(random, params));
  await changeStoredRows(session, damages);

  return [...rows.map((row) => formatStoredRow(row, layout.encoding)), ...damages];
};

const checkSoundSchemas = async (bench, seed) =>
{
  const judgements = await judgeSchemas(bench, seed, writeSoundSchema);
  const refusals = judgements.filter((judgement) => judgement.verdict !== 'read').map((judgement) => judgement.text);
  assert.deepEqual(refusals, [], 'schemas that sqlite3 wrote and does not read');
  const objectCount = judgements.reduce((count, judgement) => count + judgement.writtenCount, 0);
  assert.ok(objectCount >= FEWEST_OBJECTS * SCHEMA_COUNT, `only ${objectCount} objects in ${SCHEMA_COUNT} schemas`);
};

const checkDamagedSchemas = async (bench, seed) =>
{
  const judgements = await judgeSchemas(bench, seed, writeDamagedSchema);
  const readCount = judgements.filter((judgement) => judgement.verdict === 'read').length;
  const others = judgements.filter((judgement) => judgement.verdict === 'refused for another fault');
  const refusedCount = judgements.length - readCount;
  assert.ok(
    others.length <= MOST_OTHER_FAULTS * refusedCount,
    [
      `sqlite3 names another fault for ${others.length} of ${refusedCount} refused schemas`,
      ...others.slice(0, SHOWN_FAULTS).map((judgement) => judgement.text),
    ].join('\n\n'),
  );
  assert.ok(
    Math.min(readCount, refusedCount) >= FEWEST_OF_A_KIND * judgements.length,
    `${readCount} schemas are read and ${refusedCount} refused, so one of both is hardly compared`,
  );
};

export const schemaCases = [
  ...[0, 1].map((seed) => ({
    name: `schema: ${SCHEMA_COUNT} schemas that sqlite3 wrote, by its pragmas, seed ${seed}`,
    run: (bench) => checkSoundSchemas(bench, seed),
  })),
  ...[2, 3].map((seed) => ({
    name: `schema: ${SCHEMA_COUNT} schemas with damaged rows, seed ${seed}`,
    run: (bench) => checkDamagedSchemas(bench, seed),
  })),
];
