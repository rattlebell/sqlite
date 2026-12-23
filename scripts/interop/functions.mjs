import { expectAnswer, shortenAroundDifference } from './bench.mjs';
import { applyLayout } from './layouts.mjs';
import { toSqlLiteral, toWordSql } from './values.mjs';

// A question is one call of a function, as { expression, sql, command }: the call for a reader, the statement for
// sqlite3, and the command for the test program. Both answer `ok <words>` or `error <text>`.

export const DEFAULT_LENGTH_LIMIT = 1_000_000_000;

// The zones of tests/src/interop/functions.rt, as TZ names them.
const timeZones = {
  utc: 'UTC0',
  central_europe: 'CET-1CEST,M3.5.0,M10.5.0/3',
};

// Starts both programs as connections with the same settings.
export const openFunctions = async (bench, settings) =>
{
  const { encoding, timeZone = 'utc', lengthLimit = DEFAULT_LENGTH_LIMIT } = settings;
  const sqlite = bench.startSqlite(undefined, timeZones[timeZone]);
  const functions = bench.startFunctions();
  await applyLayout(sqlite, { pageSize: 4096, reserved: 0, encoding: encoding, autoVacuum: 'none' });
  await expectAnswer(sqlite, 'PRAGMA encoding;', encoding);
  await expectAnswer(sqlite, `.limit length ${lengthLimit}`, '');
  await expectAnswer(functions, `open ${encoding} ${timeZone} ${lengthLimit}`, 'ok');

  return { sqlite: sqlite, functions: functions, encoding: encoding };
};

const askSqlite = async (sqlite, sql) =>
{
  const answer = await sqlite.ask(sql);
  const error = answer.match(/^(?:Parse error|Error) near line \d+: (.*)/u);

  return error === null ? `ok ${answer}` : `error ${error[1]}`;
};

const toArgumentsSql = (values, collation) =>
{
  const [first, ...others] = values;

  return (collation === 'binary' ? values : [`${first} COLLATE ${collation}`, ...others]).join(', ');
};

const toColumns = (argumentCount) =>
{
  return Array.from({ length: argumentCount }, (_, i) => `a${i + 1}`);
};

// The rows of words as a table with the columns id, sort_key, a1, a2, and so on.
const toInputSql = (argumentCount, rows) =>
{
  const names = ['id', 'sort_key', ...toColumns(argumentCount)];
  const lines = rows.map(({ key, words }, i) => `(${[i + 1, key, ...words.map(toSqlLiteral)].join(', ')})`);
  const noRow = `SELECT ${names.map(() => 'NULL').join(', ')} WHERE 0`;
  const body = rows.length === 0 ? noRow : `VALUES ${lines.join(', ')}`;

  return `input(${names.join(', ')}) AS MATERIALIZED (${body})`;
};

// The call of a scalar function with the words of its arguments.
export const buildCall = ({ name, words, collation = 'binary' }) =>
{
  const expression = `${name}(${toArgumentsSql(words.map(toSqlLiteral), collation)})`;

  return {
    expression: expression,
    sql: `WITH r(v) AS MATERIALIZED (SELECT ${expression}) SELECT ${toWordSql('v')} FROM r;`,
    command: ['call', collation, `${name}/${words.length}`, ...(words.length === 0 ? [] : [words.join(',')])].join(' '),
  };
};

const toRowWord = (words) =>
{
  return words.length === 0 ? '-' : words.join(',');
};

// The call of an aggregate over rows, each the words of its arguments.
export const buildAggregateCall = ({ name, argumentCount, rows, collation = 'binary' }) =>
{
  const input = toInputSql(argumentCount, rows.map((words, i) => ({ key: i, words: words })));
  const call = `${name}(${toArgumentsSql(toColumns(argumentCount), collation)})`;

  return {
    expression: `${call} over the rows ${rows.map(toRowWord).join(' ')}`,
    sql: `WITH ${input}, r(v) AS MATERIALIZED (SELECT ${call} FROM input) SELECT ${toWordSql('v')} FROM r;`,
    command: ['aggregate', collation, `${name}/${argumentCount}`, ...rows.map(toRowWord)].join(' '),
  };
};

// The call of a function over a window that is sorted by key, for each row { key, words }. The rows, at least one,
// stand in the order of their keys. The frame is { preceding, following, excludesCurrent }, in rows, where preceding
// can be 'unbounded'; a function with a frame of its own does not heed it.
export const buildWindowCall = ({ name, argumentCount, rows, frame, collation = 'binary' }) =>
{
  const { preceding, following, excludesCurrent = false } = frame;
  const exclude = excludesCurrent ? ' EXCLUDE CURRENT ROW' : '';
  const frameSql = `ROWS BETWEEN ${preceding} PRECEDING AND ${following} FOLLOWING${exclude}`;
  const call = `${name}(${toArgumentsSql(toColumns(argumentCount), collation)}) OVER (ORDER BY sort_key ${frameSql})`;
  const rowWords = rows.map(({ key, words }) => `${key}=${toRowWord(words)}`);
  const results = `r(id, v) AS MATERIALIZED (SELECT id, ${call} FROM input)`;

  return {
    expression: `${call} over the rows ${rowWords.join(' ')}`,
    sql: [
      `WITH ${toInputSql(argumentCount, rows)}, ${results}`,
      `SELECT group_concat(${toWordSql('v')}, ',' ORDER BY id) FROM r;`,
    ].join(' '),
    command: [
      ...['window', collation, `${name}/${argumentCount}`],
      `${preceding}:${following}${excludesCurrent ? ':exclude' : ''}`,
      ...rowWords,
    ].join(' '),
  };
};

const isSameAnswer = (expected, actual) =>
{
  return expected === actual;
};

// Asks both programs each question. isSame tells whether the answer of the test program, its second parameter, is as
// good as that of sqlite3.
export const findAnswerDifferences = async (programs, questions, isSame = isSameAnswer) =>
{
  const { sqlite, functions, encoding } = programs;
  const differences = [];

  for (const { expression, sql, command } of questions)
  {
    const [expected, actual] = await Promise.all([askSqlite(sqlite, sql), functions.ask(command)]);

    if (!isSame(expected, actual))
    {
      const answers = [
        `sqlite3 ${shortenAroundDifference(expected, actual)}`,
        `sqlite_functions ${shortenAroundDifference(actual, expected)}`,
      ];
      differences.push(`${shortenAroundDifference(expression, '')} in ${encoding}: ${answers.join(', ')}`);
    }
  }

  return differences;
};

// Whether the answer of the test program is as long as sqlite3 says, which answers with the length alone where the
// digits of a word would be over the limit themselves.
export const isSameLength = (expected, actual) =>
{
  const word = actual.match(/^ok (?:null|[tb]:([0-9a-f]*))$/u);

  if (word === null)
  {
    return expected === actual;
  }

  return expected === (word[1] === undefined ? 'ok ' : `ok ${word[1].length / 2}`);
};

// Asks both programs the calls { name, words } under a limit on the length, which at least one of their answers may
// pass. sqlite3 takes the arguments from a table, which it fills before it gets the limit, since the limit binds a
// statement too. So the limit has to leave room for the statement, which is as short as it can be.
export const findLimitedDifferences = async (bench, { encoding, lengthLimit }, calls) =>
{
  const programs = await openFunctions(bench, { encoding: encoding, lengthLimit: lengthLimit });
  const { sqlite } = programs;
  const columns = toColumns(Math.max(...calls.map(({ words }) => words.length)));
  const rows = calls.map(({ words }, i) =>
  {
    return `(${[i + 1, ...columns.map((_, j) => toSqlLiteral(words[j] ?? 'null'))].join(', ')})`;
  });
  await expectAnswer(sqlite, `.limit length ${DEFAULT_LENGTH_LIMIT}`, '');
  await expectAnswer(sqlite, `CREATE TEMP TABLE t(id INTEGER PRIMARY KEY, ${columns.join(', ')});`, '');
  await expectAnswer(sqlite, `INSERT INTO t VALUES ${rows.join(', ')};`, '');
  await expectAnswer(sqlite, `.limit length ${lengthLimit}`, '');
  const questions = calls.map((call, i) => ({
    ...buildCall(call),
    sql: `SELECT octet_length(${call.name}(${toColumns(call.words.length)}))FROM t WHERE id=${i + 1};`,
  }));
  const differences = await findAnswerDifferences(programs, questions, isSameLength);

  return differences.map((difference) => `under the limit ${lengthLimit}: ${difference}`);
};
