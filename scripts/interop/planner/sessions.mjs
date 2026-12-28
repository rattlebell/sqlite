import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { askForValue, expectAnswer } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import { applyLayout, plainLayout } from '../layouts.mjs';
import { findRowDifferences } from '../schema/row-differences.mjs';
import {
  buildRunQuestion, decodeHex, decodeStatement, formatErrorPlace, hexToStatement, joinLinesBehindSemicolon,
  normalizeShownText, statementToHex,
} from '../syntax/questions.mjs';
import { createTopicCases } from '../topics.mjs';
import { parseLoggedCode, parseRefusalCode } from './logged-codes.mjs';
import { formatPlan } from './plan-lines.mjs';
import { normalizeRow, parseQuotedRows } from './quoted-rows.mjs';
import { COUNTERS } from './sql-parts.mjs';

// Statements that sqlite3 and the package run, each over its own copy of one database file. A statement is a string
// with one character for each of its bytes, as scripts/interop/syntax/questions.mjs has it, so one with a character
// above U+007F goes through encodeStatement first. It can hold several statements, of which the first one that fails is
// the last one that runs. Both programs run in the folder of the bench, so a file that a statement attaches is the same
// one for both.

// The file that bench.copyDatabase copies.
export const SQLITE_DATABASE = 'test.db';
export const PACKAGE_DATABASE = 'package.db';
const OUTPUT_FILE = 'rows.txt';
const LOG_FILE = 'log.txt';

// Where a file stands that a session names, in the folder of the bench.
export const toSessionPath = (bench, name) => join(dirname(bench.databasePath), name);

// Has a shell of sqlite3 show its rows as askSqlite reads them.
const showReadableRows = (sqlite) =>
  expectAnswer(sqlite, '.mode quote --limits off\n.headers off\n.explain off', '');

// A sqlite3 whose rows askSqlite reads, on the file of a name.
export const startSessionSqlite = async (bench, databaseName) =>
{
  const sqlite = bench.startSqlite({ databaseName: databaseName });
  await showReadableRows(sqlite);

  return sqlite;
};

const openSessionBeside = async (bench, sqlite, commandSet) =>
{
  await showReadableRows(sqlite);

  return {
    bench: bench,
    sqlite: sqlite,
    packageProgram: bench.startTestProgram(commandSet),
    inspector: bench.startSqlite({ databaseName: ':memory:' }),
    toComparedCounters: (counters) => counters,
  };
};

// commandSet is the one of those that share tests/src/interop/statement_operations.rt that runs the statements of the
// package: planner, connection, fts5, or rtree. inspector is a second sqlite3, which looks at the files while the session
// goes on, and has none of them open until it is asked to. toComparedCounters is the option of compareStatement for
// every statement of the session that has none of its own.
export const openSession = (bench, commandSet) => openSessionBeside(bench, bench.startSqlite(), commandSet);

// The same beside the sqlite3 whose ANALYZE writes samples, and which plans by them.
export const openSamplingSession = (bench, commandSet) =>
  openSessionBeside(bench, bench.startSamplingSqlite(), commandSet);

// Lines of the shell by which sqlite3 answers as the package does. It goes without the optimizations that the package
// does not have yet, since each of them can take another loop, show another line, or compute a call that fails. Each
// switch goes from here with the rewrite of the package that does the same.
const settings = [
  // The constants of equalities in the other terms, and EXISTS as a join.
  '.testctrl optimizations -PropagateConst -ExistsToJoin',
  // That a query behind FROM gets conditions from the one around it.
  '.testctrl optimizations -PushDown',
  // Of a query behind FROM: that it computes no result that nobody reads, and that the count of its rows is one of a
  // table.
  '.testctrl optimizations -NullUnusedCols -CountOfView',
  // A name in double quotes that nothing has is a string for the library and the package, and not for the shell.
  '.dbconfig dqs_ddl on',
  '.dbconfig dqs_dml on',
];

// Has a sqlite3 of a session leave its file for another one, by a connection of its own with the settings above.
export const openSqliteFile = async (sqlite, databaseName) =>
{
  // The shell shows some settings again.
  const commands = [`.open ${databaseName}`, `.output ${OUTPUT_FILE}`, ...settings, '.output'];
  await expectAnswer(sqlite, commands.join('\n'), '');
};

// Has both programs of a session leave their files for others, each by a new connection.
export const openSessionFiles = async (
  { sqlite, packageProgram },
  { sqliteFile = SQLITE_DATABASE, packageFile = PACKAGE_DATABASE } = {},
) =>
{
  await openSqliteFile(sqlite, sqliteFile);
  await expectAnswer(packageProgram, `open ${packageFile}`, 'ok');
};

// The pragmas whose value stands in the file, by their names.
const filePragmas = ['application_id', 'default_cache_size', 'user_version'];

// Any other pragma is one of the connection that writes the file, and neither program has it over its copy. So a topic
// would run without it on both sides, and pass.
const expectFilePragmas = (setup) =>
{
  const pragmas = setup.flatMap((sql) => [...sql.matchAll(/(?:^|;)\s*pragma\s+(?:\w+\.)?(\w+)/giu)]);
  const others = pragmas.map(([, name]) => name).filter((name) => !filePragmas.includes(name.toLowerCase()));
  assert.deepEqual(others, [], 'the pragmas of a setup that no copy of the file has, which belong into the statements');
};

// Has sqlite3 write a new file with the statements of setup, and both programs begin anew on a copy of it each. Of the
// pragmas setup can hold those alone that the file keeps. Beside the fields of a layout, isOldFormat is whether the
// file has the schema format 1, in which every index ascends, isWalMode whether it is in WAL mode, and
// writesShadowTables whether setup changes the tables that a virtual table keeps, as only damage does.
export const startDatabase = async (session, options = {}) =>
{
  const { isOldFormat = false, isWalMode = false, writesShadowTables = false, setup = [], ...layout } = options;
  const { bench, sqlite, packageProgram } = session;
  expectFilePragmas(setup);
  await expectAnswer(sqlite, `.open --new ${SQLITE_DATABASE}`, '');
  await applyLayout(sqlite, { ...plainLayout, ...layout });

  if (isOldFormat)
  {
    await sqlite.ask('.dbconfig legacy_file_format on');
  }

  if (writesShadowTables)
  {
    await sqlite.ask('.dbconfig defensive off');
  }

  // The empty table goes, but the file then has its encoding, also with an empty setup.
  const written = ['BEGIN;', 'CREATE TABLE made(a);', 'DROP TABLE made;', ...setup.map((sql) => `${sql};`), 'COMMIT;'];
  await expectAnswer(sqlite, ['PRAGMA synchronous = OFF;', ...written].join('\n'), '');

  if (isWalMode)
  {
    await expectAnswer(sqlite, 'PRAGMA journal_mode = wal;', "'wal'");
  }

  await openSqliteFile(sqlite, SQLITE_DATABASE);

  await bench.copyDatabase(PACKAGE_DATABASE);
  await expectAnswer(packageProgram, `open ${PACKAGE_DATABASE}`, 'ok');
};

// The rows go to a file, since the answer of a live program is read by lines and as UTF-8. Errors stay in the answer.
export const askSqlite = async ({ bench, sqlite }, statement) =>
{
  const question = buildRunQuestion(statement);
  const commands = [`.log ${LOG_FILE}`, `.output ${OUTPUT_FILE}`, question.command, '.output', '.log off'];
  const shown = await sqlite.ask(commands.join('\n'));
  const [output, log] = await Promise.all(
    [OUTPUT_FILE, LOG_FILE].map((file) => readFile(toSessionPath(bench, file), 'latin1')),
  );
  const answer = question.parseAnswer(`${shown}\n`);

  if (answer.isTaken)
  {
    return { rows: parseQuotedRows(output), failure: null };
  }

  const failed = /^Parse error/u.test(shown)
    ? { stage: 'preparing', code: parseRefusalCode(log) }
    : { stage: 'running', code: parseLoggedCode(log, answer.message) };

  return { rows: parseQuotedRows(output), failure: { ...answer, ...failed } };
};

const parsePackageFailure = ([stage, start, offset, code, message]) =>
{
  return {
    stage: stage,
    start: Number(start),
    offset: offset === '-' ? null : Number(offset),
    code: code === '-' ? null : code,
    message: decodeHex(message),
  };
};

// The failure as askSqlite gives that of sqlite3.
const toShownFailure = (statement, { stage, start, offset, code, message }) =>
{
  // The shell skips the blanks behind a statement before it takes the next one.
  const rest = statement.slice(start);
  const failed = start === 0 ? rest : rest.trimStart();
  const place = offset === null ? null : offset - (rest.length - failed.length);

  return {
    stage: stage,
    code: code,
    message: normalizeShownText(message),
    place: formatErrorPlace(failed, place),
  };
};

// The words behind a command of the test program for a statement whose parameters have these values, each a literal.
const formatOperands = (statement, parameters) =>
{
  const values = parameters.length === 0 ? [] : [`SELECT ${parameters.join(', ')}`];

  return [statement, ...values].map(statementToHex).join(' ');
};

// Gives the parameters ?1, ?2, and so on of all further statements of sqlite3 these values, or none without any.
const bindParameters = async ({ sqlite }, parameters) =>
{
  const commands = parameters.map((value, i) => `REPLACE INTO temp.sqlite_parameters VALUES ('?${i + 1}', ${value});`);
  await expectAnswer(sqlite, ['.parameter clear', '.parameter init', ...commands].join('\n'), '');
};

// What the words say that the test program answers to a text it ran: { rows, failure }, where a row is a text with a
// word for each value, and failure is null or { stage, start, offset, code, message }: where in the text the statement
// begins that failed, and where in that the fault is, or null.
export const parseRunAnswer = ([, rows, ...failure]) =>
{
  return {
    // A row of no values does not exist, so an empty text is none.
    rows: rows.split(';').filter((row) => row !== ''),
    failure: failure.length === 0 ? null : parsePackageFailure(failure),
  };
};

// The answer of a set of commands to a text as it stands there, as parseRunAnswer gives it.
export const askPackageForRawAnswer = async ({ packageProgram }, statement, parameters = []) =>
{
  const answer = await askForValue(packageProgram, `run ${formatOperands(statement, parameters)}`);

  return parseRunAnswer(answer.split(' '));
};

// The same answer as askSqlite gives that of sqlite3.
export const askPackage = async (session, statement, parameters = []) =>
{
  const { rows, failure } = await askPackageForRawAnswer(session, statement, parameters);

  return {
    rows: rows.map(normalizeRow),
    failure: failure === null ? null : toShownFailure(statement, failure),
  };
};

// The plan of a statement of the package, or null where it has none: where the package refuses it, which its run shows
// too, and where several statements stand in the text, of which sqlite3 would run all behind the first one.
const askPackageForPlan = async ({ packageProgram }, statement, parameters) =>
{
  const answer = await askForValue(packageProgram, `plan ${formatOperands(statement, parameters)}`);
  const [state, tail, lines] = answer.split(' ');

  if (state !== 'lines' || statement.slice(Number(tail)).trim() !== '')
  {
    return null;
  }

  return lines.split(';').filter((line) => line !== '').map((line) =>
  {
    const [id, parent, detail] = line.split(':');

    return { id: id, parent: parent, detail: hexToStatement(detail) };
  });
};

// What the package says is missing in it for a statement, or an empty text where it can prepare it or refuses it.
export const askForMissingPart = async ({ packageProgram }, statement) =>
{
  const answer = await askForValue(packageProgram, `plan ${statementToHex(statement)}`);
  const words = answer.split(' ');

  return words[0] === 'unsupported' ? parsePackageFailure(words).message : '';
};

// Whether sqlite3 has a transaction open.
export const isInTransaction = async ({ sqlite }) =>
{
  if ((await sqlite.ask('BEGIN;')) !== '')
  {
    return true;
  }

  await expectAnswer(sqlite, 'ROLLBACK;', '');

  return false;
};

// The plan that the rows of EXPLAIN QUERY PLAN hold.
export const rowsToPlan = (rows) =>
{
  return rows.map((row) =>
  {
    const [id, parent, , detail] = row.split(',').map((word) => word.slice('i:'.length));

    return { id: id, parent: parent, detail: hexToStatement(detail) };
  });
};

const askSqliteForPlan = async (session, statement) =>
{
  const { rows, failure } = await askSqlite(session, `EXPLAIN QUERY PLAN ${statement}`);

  if (failure !== null)
  {
    return [{ id: '1', parent: '0', detail: failure.message }];
  }

  return rowsToPlan(rows);
};

const formatFailure = (failure) =>
{
  if (failure === null)
  {
    return 'takes it';
  }

  const code = failure.code === null ? '' : ` with ${failure.code}`;

  return `fails ${failure.stage}${code}: ${failure.message}${failure.place}`;
};

const findFailureDifference = (sqliteFailure, packageFailure) =>
{
  const failures = [sqliteFailure, packageFailure];
  // sqlite3 logs no code for some failures, such as a lock of another connection, and the commands planner have none
  // for a statement that is refused.
  const isCodeMissing = failures.some((failure) => failure?.code === null);
  const [sqliteText, packageText] = failures
    .map((failure) => (isCodeMissing && failure !== null ? { ...failure, code: null } : failure))
    .map(formatFailure);

  return sqliteText === packageText ? [] : [`sqlite3 ${sqliteText}\nthe package ${packageText}`];
};

const findFirstRowDifference = (sqliteRows, packageRows) =>
{
  const count = Math.max(sqliteRows.length, packageRows.length);
  const place = Array.from({ length: count }, (_, i) => i).find((i) => sqliteRows[i] !== packageRows[i]);

  if (place === undefined)
  {
    return [];
  }

  const rows = { sqliteRows: sqliteRows.slice(place, place + 1), packageRows: packageRows.slice(place, place + 1) };
  const subject = `row ${place + 1}, of ${sqliteRows.length} in sqlite3 and ${packageRows.length} in the package`;

  return findRowDifferences(subject, rows, 'UTF-8');
};

// The differences of two answers, as askSqlite and askPackage give them.
export const findAnswerDifferences = (sqliteAnswer, otherAnswer) =>
{
  return [
    ...findFailureDifference(sqliteAnswer.failure, otherAnswer.failure),
    ...findFirstRowDifference(sqliteAnswer.rows, otherAnswer.rows),
  ];
};

const findPlanDifference = async (session, statement, { parameters, toComparedPlan }) =>
{
  // sqlite3 carries out some pragmas while it prepares them, also behind EXPLAIN QUERY PLAN.
  const isPragma = /^\s*pragma\b/iu.test(statement);
  const packagePlan = isPragma ? null : await askPackageForPlan(session, statement, parameters);

  if (packagePlan === null)
  {
    return [];
  }

  const [sqliteLines, packageLines] = [await askSqliteForPlan(session, statement), packagePlan]
    .map((plan) => formatPlan(toComparedPlan(plan)).map(decodeStatement).join('\n'));

  return sqliteLines === packageLines ? [] : [`sqlite3 plans\n${sqliteLines}\nthe package plans\n${packageLines}`];
};

const findCounterDifference = async ({ sqlite, packageProgram }, toComparedCounters) =>
{
  const sqliteLine = await sqlite.ask(`${COUNTERS};`);

  // A schema that cannot be read is in the way of every query, and the package is asked for them by no query.
  if (/^Parse error/u.test(sqliteLine))
  {
    return [];
  }

  const packageLine = await askForValue(packageProgram, 'counters');
  const [counters, packageCounters] = [sqliteLine.split(','), packageLine.split('|')]
    .map((given) => toComparedCounters(given).join());

  return counters === packageCounters
    ? []
    : [`changes(), total_changes(), last_insert_rowid(): sqlite3 ${counters}, the package ${packageCounters}`];
};

// Runs one statement on both sides: { isTaken, rows, packageAnswer, differences }, where rows are those of sqlite3, each
// a text with a word for each value, packageAnswer is { rows, failure } of the package, and differences is a list of one
// text with the first thing that is not the same, or of none. The plan is asked for before the statement changes
// anything, unless isPlanLeftOut, since EXPLAIN QUERY PLAN sets changes() back to 0 in sqlite3. adaptFailure gets the
// failures of sqlite3 and of the package, and gives what is expected of the package where the two are known to differ.
// toComparedRows gives what of the rows is compared, toComparedPlan what of a plan, and toComparedCounters what of
// changes(), total_changes(), and last_insert_rowid(), which it gets in a list. packageStatement is what the package
// runs, where the two may not write one file. parameters are the values of its parameters, each a literal. The shell
// keeps them in a table, so changes() and its kin are then left out.
export const compareStatement = async (
  session,
  statement,
  {
    isPlanLeftOut = false,
    adaptFailure = (failure) => failure,
    toComparedRows = (rows) => rows,
    toComparedPlan = (plan) => plan,
    toComparedCounters = session.toComparedCounters,
    packageStatement = statement,
    parameters = [],
  } = {},
) =>
{
  const hasParameters = parameters.length > 0;

  if (hasParameters)
  {
    await bindParameters(session, parameters);
  }

  const joined = joinLinesBehindSemicolon(statement);
  const planDifference = isPlanLeftOut
    ? []
    : await findPlanDifference(session, joined, { parameters: parameters, toComparedPlan: toComparedPlan });
  const sqliteAnswer = await askSqlite(session, joined);
  const packageAnswer = await askPackage(session, joinLinesBehindSemicolon(packageStatement), parameters);
  const expectedFailure =
    sqliteAnswer.failure === null ? null : adaptFailure(sqliteAnswer.failure, packageAnswer.failure);
  const differences = [
    ...findAnswerDifferences(
      { rows: toComparedRows(sqliteAnswer.rows), failure: expectedFailure },
      { rows: toComparedRows(packageAnswer.rows), failure: packageAnswer.failure },
    ),
    ...planDifference,
    ...(hasParameters ? [] : await findCounterDifference(session, toComparedCounters)),
  ];

  return {
    isTaken: sqliteAnswer.failure === null,
    rows: sqliteAnswer.rows,
    packageAnswer: packageAnswer,
    differences: differences.slice(0, 1).map((difference) => `${decodeStatement(joined)}\n${difference}`),
  };
};

// Runs a read behind a statement, and joins the differences of both: { isTaken, rows, differences, isLast }, where
// isTaken is that of the statement and rows are those of the read. compared is what compareStatement gave for the
// statement, which is the same string here as there, and the options are those of compareStatement for the read.
export const compareReadBehind = async (session, { statement, compared, read, ...options }) =>
{
  const { rows, differences: readDifferences } = await compareStatement(session, read, options);
  const differences = [
    ...compared.differences,
    ...readDifferences.map((difference) => `${decodeStatement(statement)}\n${difference}`),
  ];

  // Behind a difference the two databases are not the same any more.
  return { isTaken: compared.isTaken, rows: rows, differences: differences, isLast: differences.length > 0 };
};

// Where the commands of check answer something else over the file of the package than over that of sqlite3, in a list
// of one text, or of none. sqlite runs them, and then stands on the file of the package. No transaction may be open in
// the package.
export const findCheckDifference = async (sqlite, check) =>
{
  // An error names the line of the input where it came up, which is another one each time.
  const checkFile = async (file) => (await sqlite.ask(`.open ${file}\n${check}`)).replaceAll(/ near line \d+/gu, '');
  const answer = await checkFile(SQLITE_DATABASE);
  const packageAnswer = await checkFile(PACKAGE_DATABASE);

  return packageAnswer === answer
    ? []
    : [`${check}\nover the file of sqlite3: ${answer}\nand over that of the package: ${packageAnswer}`];
};

// The damage in the file of the package, as findCheckDifference gives it. A few statements damage the file of sqlite3
// itself too.
export const findDamage = ({ sqlite }) => findCheckDifference(sqlite, 'PRAGMA integrity_check;');

// The statements for findDifferences, with their plans left out of the comparison.
export const withoutPlans = (statements) => statements.map((sql) => ({ sql: sql, isPlanLeftOut: true }));

// The differences of statements that run one behind the other in an open session, as texts in their order. A statement
// is a string, or { sql, ...options } with the options of compareStatement.
export const findDifferences = async (session, statements) =>
{
  const differences = [];

  for (const statement of statements)
  {
    const { sql, ...options } = typeof statement === 'string' ? { sql: statement } : statement;
    const compared = await compareStatement(session, sql, options);
    differences.push(...compared.differences);
  }

  return differences;
};

// Holds the package to sqlite3 for statements that run one behind the other over one database. open opens the session
// with commandSet, as openSession does, and the other options are those of startDatabase, such as the encoding and the
// setup.
export const compareStatements = async (
  bench,
  statements,
  { commandSet = 'planner', open = openSession, ...options } = {},
) =>
{
  const session = await open(bench, commandSet);
  await startDatabase(session, options);
  const differences = await findDifferences(session, statements);

  expectNoDifferences([...differences, ...(await findDamage(session))]);
};

const topicKeys = ['name', 'setup', 'statements', 'options'];

// Without its setup a topic compares only what an empty database makes of the statements, which is the same on both
// sides for most of them. So a key that nobody reads must not pass.
const expectKnownKeys = (topic) =>
{
  const others = Object.keys(topic).filter((key) => !topicKeys.includes(key));
  assert.deepEqual(others, [], `the keys of the topic "${topic.name}" that nothing reads`);
};

// Cases for topics, each { name, setup, statements, options }, in which nothing is random. options, which a topic can
// lack, are further ones of startDatabase. open opens the session of each.
export const createStatementCases = (commandSet, topics, open = openSession) =>
{
  topics.forEach(expectKnownKeys);

  return createTopicCases({
    subject: commandSet,
    firstSeed: 0,
    topics: topics,
    check: (bench, { setup, statements, options }, { encoding }) =>
      compareStatements(bench, statements, {
        ...options,
        commandSet: commandSet,
        open: open,
        encoding: encoding,
        setup: setup,
      }),
  });
};

export const createPlannerCases = (topics, open) => createStatementCases('planner', topics, open);
