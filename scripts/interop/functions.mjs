import { expectAnswer, shortenAroundDifference } from './bench.mjs';
import { expectNoDifferences } from './differences.mjs';
import { applyLayout, plainLayout } from './layouts.mjs';
import { createTopicCases } from './topics.mjs';
import { countBytes, takeBytesAs, toSqlLiteral, toWordSql, toWordsSql } from './values.mjs';

// A question is one statement with a call of a function or some, as { expression, sql, command }: the call for a
// reader, the statement for sqlite3, and the command for the test program. Both answer `ok <words>` or `error <text>`.

export const DEFAULT_LENGTH_LIMIT = 1_000_000_000;

const SHOWN_CALL_LENGTH = 4000;

// The zones of tests/src/interop/functions.rt, as TZ names them.
const timeZones = {
  utc: 'UTC0',
  central_europe: 'CET-1CEST,M3.5.0,M10.5.0/3',
  // West of UTC, by no whole hour, and without daylight saving.
  newfoundland: '<-0330>3:30',
};

// Starts both programs as connections with the same settings.
export const openFunctions = async (bench, settings) =>
{
  const { encoding, timeZone = 'utc', lengthLimit = DEFAULT_LENGTH_LIMIT } = settings;
  const sqlite = bench.startSqlite({ timeZone: timeZones[timeZone] });
  const functions = bench.startTestProgram('functions');
  await applyLayout(sqlite, { ...plainLayout, encoding: encoding });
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

// An operator that is a function too, such as ->, needs quotes around its name.
const toNameSql = (name) =>
{
  return /^\w+$/u.test(name) ? name : `"${name}"`;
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

const isJsonWord = (word) =>
{
  return word.startsWith('j:');
};

// The rows of words as a table with the columns id, sort_key, a1, a2, and so on, and the arguments that a call takes
// from it. No table keeps a subtype, so where a column holds a text of JSON, another one, is_json1 for a1, says in
// which rows, and the call itself gives it the subtype.
const buildInput = (argumentCount, rows) =>
{
  const columns = toColumns(argumentCount);
  const jsonPlaces = columns.map((_, i) => i).filter((i) => rows.some(({ words }) => isJsonWord(words[i])));
  const names = ['id', 'sort_key', ...columns, ...jsonPlaces.map((i) => `is_json${i + 1}`)];
  const lines = rows.map(({ key, words }, i) =>
  {
    const values = words.map((word) => toSqlLiteral(isJsonWord(word) ? takeBytesAs('t', word) : word));

    return `(${[i + 1, key, ...values, ...jsonPlaces.map((place) => Number(isJsonWord(words[place])))].join(', ')})`;
  });
  const noRow = `SELECT ${names.map(() => 'NULL').join(', ')} WHERE 0`;
  const body = rows.length === 0 ? noRow : `VALUES ${lines.join(', ')}`;

  return {
    sql: `input(${names.join(', ')}) AS MATERIALIZED (${body})`,
    arguments: columns.map((column, i) =>
    {
      return jsonPlaces.includes(i) ? `iif(is_json${i + 1}, json(${column}), ${column})` : column;
    }),
  };
};

const toRowWord = (words) =>
{
  return words.length === 0 ? '-' : words.join(',');
};

// The call of a function on the SQL of its arguments. outerName, which can be left out, is a function of one argument
// around it, which sees the subtype of what the call answers too.
const toCallSql = ({ name, collation = 'binary', outerName }, values) =>
{
  const call = `${toNameSql(name)}(${toArgumentsSql(values, collation)})`;

  return outerName === undefined ? call : `${outerName}(${call})`;
};

const wrapCommand = (outerName, command) =>
{
  return outerName === undefined ? command : `on ${outerName} ${command}`;
};

const toCallCommand = ({ name, words, collation = 'binary', outerName }) =>
{
  return wrapCommand(outerName, `call ${collation} ${name}/${words.length} ${toRowWord(words)}`);
};

// The call of a scalar function, as the builders below take it, from its name and the words of its arguments.
export const toCall = ([name, ...words]) =>
{
  return { name: name, words: words };
};

// The call { name, words, collation, outerName } of a scalar function. answerSql is what sqlite3 answers of its
// result v.
export const buildCall = ({ answerSql = toWordSql('v'), ...call }) =>
{
  const expression = toCallSql(call, call.words.map(toSqlLiteral));

  return {
    expression: expression,
    sql: `WITH r(v) AS MATERIALIZED (SELECT ${expression}) SELECT ${answerSql} FROM r;`,
    command: toCallCommand(call),
  };
};

// Calls of scalar functions, as buildCall takes them, as the columns of one statement in their order. They read their
// arguments from a table, since sqlite3 may evaluate a call with constant arguments ahead of the others.
export const buildColumnCalls = (calls) =>
{
  const words = calls.flatMap((call) => call.words);
  const input = buildInput(words.length, [{ key: 0, words: words }]);
  const columns = calls.map((call, i) =>
  {
    const start = calls.slice(0, i).reduce((count, earlier) => count + earlier.words.length, 0);

    return toCallSql(call, input.arguments.slice(start, start + call.words.length));
  }).join(', ');
  const names = calls.map((_, i) => `v${i + 1}`);
  const results = `r(${names.join(', ')}) AS MATERIALIZED (SELECT ${columns} FROM input)`;

  return {
    expression: `${columns} over the row ${toRowWord(words)}`,
    sql: `WITH ${input.sql}, ${results} SELECT ${toWordsSql(names)} FROM r;`,
    command: `columns ${calls.map(toCallCommand).join(' then ')}`,
  };
};

// The call { name, argumentCount, rows, collation, outerName } of an aggregate over rows, each the words of its
// arguments.
export const buildAggregateCall = ({ rows, argumentCount, ...aggregate }) =>
{
  const { name, collation = 'binary', outerName } = aggregate;
  const input = buildInput(argumentCount, rows.map((words, i) => ({ key: i, words: words })));
  const call = toCallSql(aggregate, input.arguments);
  const rowWords = rows.map(toRowWord);
  const command = ['aggregate', collation, `${name}/${argumentCount}`, ...rowWords].join(' ');

  return {
    expression: `${call} over the rows ${rowWords.join(' ')}`,
    sql: `WITH ${input.sql}, r(v) AS MATERIALIZED (SELECT ${call} FROM input) SELECT ${toWordSql('v')} FROM r;`,
    command: wrapCommand(outerName, command),
  };
};

// The call of a function over a window that is sorted by key, for each row { key, words }. The rows, at least one,
// stand in the order of their keys. The frame is { preceding, following, excludesCurrent }, in rows, where preceding
// can be 'unbounded'; a function with a frame of its own does not heed it.
export const buildWindowCall = ({ name, argumentCount, rows, frame, collation = 'binary' }) =>
{
  const { preceding, following, excludesCurrent } = frame;
  const exclude = excludesCurrent ? ' EXCLUDE CURRENT ROW' : '';
  const frameSql = `ROWS BETWEEN ${preceding} PRECEDING AND ${following} FOLLOWING${exclude}`;
  const input = buildInput(argumentCount, rows);
  const callSql = toCallSql({ name: name, collation: collation }, input.arguments);
  const call = `${callSql} OVER (ORDER BY sort_key ${frameSql})`;
  const rowWords = rows.map(({ key, words }) => `${key}=${toRowWord(words)}`);
  const results = `r(id, v) AS MATERIALIZED (SELECT id, ${call} FROM input)`;

  return {
    expression: `${call} over the rows ${rowWords.join(' ')}`,
    sql: [
      `WITH ${input.sql}, ${results}`,
      `SELECT group_concat(${toWordSql('v')}, ',' ORDER BY id) FROM r;`,
    ].join(' '),
    command: [
      ...['window', collation, `${name}/${argumentCount}`],
      `${preceding}:${following}${excludesCurrent ? ':exclude' : ''}`,
      ...rowWords,
    ].join(' '),
  };
};

// The keys of one to 16 rows, which rise, some of them in groups of peers.
const pickKeys = (random) =>
{
  const steps = Array.from({ length: 1 + random.pickBelow(16) }, () => random.pickFrom([0, 0, 1, 2]));

  return steps.map((_, i) => steps.slice(0, i + 1).reduce((sum, step) => sum + step, 0));
};

const pickFrame = (random) =>
{
  return {
    preceding: random.pickFrom([0, 0, 1, 2, 3, 5, 'unbounded']),
    following: random.pickFrom([0, 0, 0, 1, 2, 4]),
    excludesCurrent: random.pickBelow(4) === 0,
  };
};

// The call { name, argumentCount, collation } over a window with random keys and a random frame. buildRow gives the
// words of the arguments of one row.
export const pickWindowQuestion = (random, call, buildRow) =>
{
  return buildWindowCall({
    ...call,
    rows: pickKeys(random).map((key) => ({ key: key, words: buildRow() })),
    frame: pickFrame(random),
  });
};

const isSameAnswer = (expected, actual) =>
{
  return expected === actual;
};

// The call as a reader can ask it again. One that is too long for that is found by its place among the questions,
// which are the same for the same seed.
const showCall = (expression, place) =>
{
  return expression.length <= SHOWN_CALL_LENGTH
    ? expression
    : `${expression.slice(0, SHOWN_CALL_LENGTH)} (cut from ${expression.length} characters, question ${place})`;
};

// Asks both programs each question. isSame tells whether the answer of the test program, its second parameter, is as
// good as that of sqlite3.
export const findAnswerDifferences = async (programs, questions, isSame = isSameAnswer) =>
{
  const { sqlite, functions, encoding } = programs;
  const differences = [];

  for (const [i, { expression, sql, command }] of questions.entries())
  {
    const [expected, actual] = await Promise.all([askSqlite(sqlite, sql), functions.ask(command)]);

    if (!isSame(expected, actual))
    {
      const answers = [
        `sqlite3 ${shortenAroundDifference(expected, actual)}`,
        `sqlite_functions ${shortenAroundDifference(actual, expected)}`,
      ];
      differences.push(`${showCall(expression, i + 1)} in ${encoding}: ${answers.join(', ')}`);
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

// Asks both programs the calls under a limit on the length, which at least one of their answers may pass, but for the
// calls with an argument that is longer than the limit itself. A call is { name, words } for a scalar function, and
// what buildAggregateCall takes for an aggregate, with a row at least. sqlite3 takes the arguments from a table, which
// it fills before it gets the limit, since the limit binds a statement too. So the limit has to leave room for the
// statement, which is as short as it can be: none below 60 does.
export const findLimitedDifferences = async (bench, { encoding, lengthLimit }, allCalls) =>
{
  const toRows = ({ words, rows = [words] }) => rows;
  // The word of a number is always shorter than the limit.
  const calls = allCalls.filter((call) => toRows(call).flat().every((word) => countBytes(word) <= lengthLimit));
  const programs = await openFunctions(bench, { encoding: encoding, lengthLimit: lengthLimit });
  const { sqlite } = programs;
  const columns = toColumns(Math.max(...calls.map((call) => toRows(call)[0].length)));
  const lines = calls.flatMap((call, i) => toRows(call).map((words) =>
  {
    return `(${[i + 1, ...columns.map((_, j) => toSqlLiteral(words[j] ?? 'null'))].join(', ')})`;
  }));
  await expectAnswer(sqlite, `.limit length ${DEFAULT_LENGTH_LIMIT}`, '');
  await expectAnswer(sqlite, `CREATE TEMP TABLE t(id INTEGER, ${columns.join(', ')});`, '');
  await expectAnswer(sqlite, `INSERT INTO t VALUES ${lines.join(', ')};`, '');
  await expectAnswer(sqlite, `.limit length ${lengthLimit}`, '');
  const questions = calls.map((call, i) =>
  {
    const callSql = `${toNameSql(call.name)}(${toColumns(toRows(call)[0].length)})`;

    return {
      ...(call.rows === undefined ? buildCall(call) : buildAggregateCall(call)),
      sql: `SELECT octet_length(${callSql})FROM t WHERE id=${i + 1};`,
    };
  });
  const differences = await findAnswerDifferences(programs, questions, isSameLength);

  return differences.map((difference) => `under the limit ${lengthLimit}: ${difference}`);
};

// The buildQuestions of a topic that asks what pick makes of random numbers and the encoding, count times.
export const pickMany = (count, pick) =>
{
  return (random, encoding) => Array.from({ length: count }, () => pick(random, encoding));
};

// A case for each topic { name, buildQuestions, timeZone, lengthLimit, isSame } in each encoding. buildQuestions gets
// random numbers and the encoding, timeZone and lengthLimit are settings of openFunctions, and isSame is that of
// findAnswerDifferences; the last three can be left out.
export const createFunctionCases = (firstSeed, topics) =>
{
  return createTopicCases({
    subject: 'functions',
    firstSeed: firstSeed,
    topics: topics,
    check: async (bench, topic, { encoding, random }) =>
    {
      const { buildQuestions, timeZone, lengthLimit, isSame } = topic;
      const settings = { encoding: encoding, timeZone: timeZone, lengthLimit: lengthLimit };
      const programs = await openFunctions(bench, settings);
      expectNoDifferences(await findAnswerDifferences(programs, buildQuestions(random, encoding), isSame));
    },
  });
};

// From the least that findLimitedDifferences takes on, close together around sizes of buffers, such as the 70 bytes of
// SQLITE_PRINT_BUF_SIZE.
const defaultLimits = [60, 61, 70, 71, 72, 73, 80, 100, 127, 128, 129, 200, 300, 1199, 1200, 1201, 2500, 5003];

// A case for each topic { name, limits, buildCalls } in each encoding, which goes through the limits, or through the
// default ones. buildCalls gets random numbers, the encoding, and the limit, and gives calls as findLimitedDifferences
// takes them.
export const createLimitCases = (firstSeed, topics) =>
{
  return createTopicCases({
    subject: 'functions',
    firstSeed: firstSeed,
    topics: topics,
    check: async (bench, { limits = defaultLimits, buildCalls }, { encoding, random }) =>
    {
      const differences = [];

      for (const limit of limits)
      {
        const calls = buildCalls(random, encoding, limit);
        differences.push(...(await findLimitedDifferences(bench, { encoding: encoding, lengthLimit: limit }, calls)));
      }

      expectNoDifferences(differences);
    },
  });
};
