import assert from 'node:assert/strict';

import { expectAnswer, expectText } from '../bench.mjs';
import { applyLayout, encodings } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { buildEdgeValues, collations, pickOperand, pickRelative, toSqlLiteral, toWordSql } from '../values.mjs';

const SHOWN_DIFFERENCES = 20;

const affinities = ['text', 'numeric', 'integer', 'real'];

// The operands stand in a table, since a constant in SQL is folded and its text can change a real. A column without a
// type keeps a and b as they are. a_text and its siblings hold what a column of that type makes of a, and give a
// comparison the affinity of that type. sqlite3 answers in words, which carry the bits of a real.
const createOperandsSql = [
  'CREATE TABLE operands(id INTEGER PRIMARY KEY, a, b, zero INTEGER DEFAULT 0,',
  `${affinities.map((affinity) => `a_${affinity} ${affinity.toUpperCase()}`).join(', ')});`,
].join(' ');

const fillConvertedSql = `UPDATE operands SET ${affinities.map((affinity) => `a_${affinity} = a`).join(', ')};`;

// Each edge beside several others, and random operands beside random ones, where half of the pairs are related.
const buildPairs = (random, encoding) =>
{
  const edges = buildEdgeValues(encoding);
  const lefts = [
    ...Array.from({ length: 6 }, () => edges).flat(),
    ...Array.from({ length: 4000 }, () => pickOperand(random, encoding)),
  ];

  return lefts.map((left) =>
  {
    const pickRights = [
      () => pickRelative(random, left, encoding),
      () => pickRelative(random, left, encoding),
      () => random.pickFrom(edges),
      () => pickOperand(random, encoding),
    ];

    return { a: left, b: random.pickFrom(pickRights)() };
  });
};

const loadWords = async (sqlite, wordSql) =>
{
  return (await sqlite.ask(`SELECT group_concat(${wordSql}, ',' ORDER BY id) FROM operands;`)).split(',');
};

// Fills the table and starts both programs. The seed gives the operands again.
const openOperands = async (bench, encoding, seed) =>
{
  bench.steps.push(`seed ${seed}`);
  const pairs = buildPairs(createRandom(seed), encoding);
  const layout = { pageSize: 4096, reserved: 0, encoding: encoding, autoVacuum: 'none' };
  const [sqlite, values] = [bench.startSqlite(), bench.startValues()];
  await applyLayout(sqlite, layout);
  const rows = pairs.map(({ a, b }, i) => `(${i + 1}, ${toSqlLiteral(a)}, ${toSqlLiteral(b)})`);
  const fill = `INSERT INTO operands(id, a, b) VALUES ${rows.join(', ')};`;
  await expectAnswer(sqlite, ['BEGIN;', createOperandsSql, fill, fillConvertedSql, 'COMMIT;'].join(' '), '');
  const wordsOfColumns = new Map();

  for (const column of ['a', 'b', 'zero', ...affinities.map((affinity) => `a_${affinity}`)])
  {
    wordsOfColumns.set(column, await loadWords(sqlite, toWordSql(column)));
  }

  for (const column of ['a', 'b'])
  {
    const written = pairs.map((pair) => pair[column]).join(',');
    expectText(wordsOfColumns.get(column).join(','), written, `the operands ${column} in the table`);
  }

  return { sqlite: sqlite, values: values, layout: layout, encoding: encoding, wordsOfColumns: wordsOfColumns };
};

// Each difference as SQL that a reader can run, with both answers.
const describeDifferences = (params) =>
{
  const { operands, expression, columns, expected, actual } = params;

  return expected.flatMap((expectedWord, i) =>
  {
    if (expectedWord === actual[i])
    {
      return [];
    }

    const operandsSql = columns.map(
      (column) => `${column} = ${toSqlLiteral(operands.wordsOfColumns.get(column)[i])}`,
    );
    const answers = `sqlite3 ${expectedWord}, sqlite_vm ${actual[i]}`;

    return [`${expression} with ${operandsSql.join(', ')} in ${operands.encoding}: ${answers}`];
  });
};

const expectNoDifferences = (differences) =>
{
  const shown = differences.slice(0, SHOWN_DIFFERENCES).join('\n');
  assert.equal(differences.length, 0, `${differences.length} answers differ, of which the first are:\n${shown}`);
};

// A check is { expression, command, columns }: the SQL, the command of the test program, and the columns whose values
// the command gets. wordSql is there where the answer in SQL is no value, and toWord where that of the test program is
// none.
const findDifferences = async (operands, checks) =>
{
  const differences = [];

  for (const { expression, command, columns, wordSql = toWordSql(expression), toWord = (word) => word } of checks)
  {
    const words = columns.map((column) => operands.wordsOfColumns.get(column).join(','));
    const [expected, answer] = await Promise.all([
      loadWords(operands.sqlite, wordSql),
      operands.values.ask(`${command} ${words.join(' ')}`),
    ]);
    assert.match(answer, /^ok /u, `the answer to ${command}`);
    const actual = answer.slice('ok '.length).split(',').map(toWord);
    assert.equal(actual.length, expected.length, `the number of answers to ${command}`);
    differences.push(
      ...describeDifferences({
        operands: operands,
        expression: expression,
        columns: columns,
        expected: expected,
        actual: actual,
      }),
    );
  }

  return differences;
};

const buildConversionChecks = (encoding) =>
{
  return [
    ...['blob', ...affinities].map((affinity) => ({
      expression: `CAST(a AS ${affinity.toUpperCase()})`,
      command: `cast ${encoding} ${affinity}`,
      columns: ['a'],
    })),
    { expression: 'a', command: `affinity ${encoding} blob`, columns: ['a'] },
    ...affinities.map((affinity) => ({
      expression: `a_${affinity}`,
      command: `affinity ${encoding} ${affinity}`,
      columns: ['a'],
    })),
    // The bytes alone: a cast of a blob to a text would drop half a character at its end.
    {
      expression: 'CAST(a AS BLOB)',
      command: `text ${encoding}`,
      columns: ['a'],
      toWord: (word) => word.replace('t:', 'b:'),
    },
    // ceil reads a text by sqlite3_value_numeric_type, which is what whole_number_of follows.
    {
      expression: "CASE typeof(ceil(a)) WHEN 'null' THEN a WHEN 'integer' THEN ceil(a) ELSE CAST(a AS REAL) END",
      command: `whole_number ${encoding}`,
      columns: ['a'],
    },
  ];
};

const unaryOperators = {
  bit_not: '~a',
  not: 'NOT a',
  is_true: 'a IS TRUE',
  is_not_true: 'a IS NOT TRUE',
  is_false: 'a IS FALSE',
  is_not_false: 'a IS NOT FALSE',
};

const buildUnaryChecks = (encoding) =>
{
  return [
    ...Object.entries(unaryOperators).map(([operator, expression]) => ({
      expression: `(${expression})`,
      command: `unary ${encoding} ${operator}`,
      columns: ['a'],
    })),
    { expression: '(-a)', command: `binary ${encoding} subtract`, columns: ['zero', 'a'] },
  ];
};

const binaryOperators = {
  add: '+',
  subtract: '-',
  multiply: '*',
  divide: '/',
  remainder: '%',
  bit_and: '&',
  bit_or: '|',
  shift_left: '<<',
  shift_right: '>>',
  concatenate: '||',
  and: 'AND',
  or: 'OR',
};

const buildBinaryChecks = (encoding) =>
{
  return Object.entries(binaryOperators).map(([operator, symbol]) => ({
    expression: `(a ${symbol} b)`,
    command: `binary ${encoding} ${operator}`,
    columns: ['a', 'b'],
  }));
};

const comparisons = {
  equal: '=',
  not_equal: '<>',
  less: '<',
  less_or_equal: '<=',
  greater: '>',
  greater_or_equal: '>=',
  is: 'IS',
  is_not: 'IS NOT',
};

// The plus takes the affinity of its column from b, so that the one of the other side holds.
const comparedSides = [
  { affinity: 'blob', left: 'a', right: 'b', columns: ['a', 'b'] },
  ...affinities.flatMap((affinity) => [
    { affinity: affinity, left: `a_${affinity}`, right: '(+b)', columns: [`a_${affinity}`, 'b'] },
    { affinity: affinity, left: '(+b)', right: `a_${affinity}`, columns: ['b', `a_${affinity}`] },
  ]),
];

const buildComparisonChecks = (encoding) =>
{
  return comparedSides.flatMap(({ affinity, left, right, columns }) =>
    collations.flatMap((collation) =>
      Object.entries(comparisons).map(([comparison, symbol]) => ({
        expression: `(${left} COLLATE ${collation} ${symbol} ${right})`,
        command: `compare ${encoding} ${affinity} ${collation} ${comparison}`,
        columns: columns,
      })),
    ),
  );
};

// In ascending order, with gaps around the reals that lie between two integers.
const landmarkRowids = [
  ...[-(2n ** 63n), -(2n ** 63n) + 1n, -(2n ** 53n) - 1n, -(2n ** 53n), -5n, -2n, -1n, 0n, 1n, 2n, 5n, 6n, 10n, 1000n],
  ...[2n ** 53n - 1n, 2n ** 53n, 2n ** 53n + 1n, 2n ** 63n - 1024n, 2n ** 63n - 2n, 2n ** 63n - 1n],
];

// The word of the rowid among landmarkRowids that a seek of the test program leads to.
const findLandmark = (seek) =>
{
  const [target, rowidText] = seek.split(':');
  const targetRowid = BigInt(rowidText ?? 0);
  const finders = {
    Before: () => landmarkRowids.findLast((rowid) => rowid < targetRowid),
    AtOrBefore: () => landmarkRowids.findLast((rowid) => rowid <= targetRowid),
    Equal: () => landmarkRowids.find((rowid) => rowid === targetRowid),
    AtOrAfter: () => landmarkRowids.find((rowid) => rowid >= targetRowid),
    After: () => landmarkRowids.find((rowid) => rowid > targetRowid),
    last: () => landmarkRowids.at(-1),
    nowhere: () => undefined,
  };
  const found = finders[target]();

  return found === undefined ? 'null' : `i:${found}`;
};

const seekBounds = {
  Before: { symbol: '<', direction: 'DESC' },
  AtOrBefore: { symbol: '<=', direction: 'DESC' },
  Equal: { symbol: '=', direction: 'ASC' },
  AtOrAfter: { symbol: '>=', direction: 'ASC' },
  After: { symbol: '>', direction: 'ASC' },
};

const buildSeekChecks = (encoding) =>
{
  return Object.entries(seekBounds).map(([bound, { symbol, direction }]) => ({
    expression: `(SELECT n FROM landmarks WHERE n ${symbol} a ORDER BY n ${direction} LIMIT 1)`,
    command: `seek ${encoding} ${bound}`,
    columns: ['a'],
    toWord: findLandmark,
  }));
};

const strictTypes = ['any', 'blob', 'integer', 'real', 'text'];

const createStrictSql = (strictType) =>
{
  return `CREATE TABLE strict_${strictType}(id INTEGER PRIMARY KEY, a ${strictType.toUpperCase()}) STRICT;`;
};

const buildStrictChecks = (encoding) =>
{
  return strictTypes.map((strictType) =>
  {
    const taken = `(SELECT taken.a FROM strict_${strictType} AS taken WHERE taken.id = operands.id)`;
    const isTaken = `EXISTS (SELECT 1 FROM strict_${strictType} AS taken WHERE taken.id = operands.id)`;

    return {
      expression: `a in a column ${strictType.toUpperCase()} of a STRICT table`,
      command: `strict ${encoding} ${strictType}`,
      columns: ['a'],
      wordSql: `CASE WHEN ${isTaken} THEN ${toWordSql(taken)} ELSE 'refused' END`,
    };
  });
};

const fillStrictTables = async (operands) =>
{
  const { sqlite, wordsOfColumns } = operands;
  await expectAnswer(sqlite, strictTypes.map(createStrictSql).join(' '), '');
  // One statement and one line for each value, since a refused one ends its statement and the rest of its line. The
  // refusals are the answer, and the rows that are there tell the same.
  const inserts = strictTypes.flatMap((strictType) =>
    wordsOfColumns
      .get('a')
      .map((_, i) => `INSERT INTO strict_${strictType} SELECT id, a FROM operands WHERE id = ${i + 1};`),
  );
  await sqlite.ask(['BEGIN;', ...inserts, 'COMMIT;'].join('\n'));
};

// What the records of the table hold for each column, which SQL does not show: a real can stand there as an integer.
const findStoredDifferences = async (bench, operands) =>
{
  const { sqlite, values, layout, encoding, wordsOfColumns } = operands;
  const root = await sqlite.ask("SELECT rootpage FROM sqlite_schema WHERE name = 'operands';");
  const trees = await bench.startTrees(layout);
  await expectAnswer(trees, 'begin read', 'ok');
  const rows = (await trees.ask(`rows table ${root}`)).slice('ok '.length).split(';');
  await expectAnswer(trees, 'end', 'ok');
  const records = rows.map((row) => row.slice(row.indexOf('=') + 1).split(','));
  const differences = [];

  for (const [i, affinity] of affinities.entries())
  {
    const answer = await values.ask(`stored ${encoding} ${affinity} ${wordsOfColumns.get('a').join(',')}`);
    differences.push(
      ...describeDifferences({
        operands: operands,
        expression: `the record for a column ${affinity.toUpperCase()}`,
        columns: ['a'],
        // The columns id, a, b, and zero stand before.
        expected: records.map((record) => record[4 + i]),
        actual: answer.slice('ok '.length).split(','),
      }),
    );
  }

  return differences;
};

const createChecksCase = (topic, buildChecks, encoding, seed) =>
{
  return {
    name: `values: ${topic}, ${encoding}`,
    run: async (bench) =>
    {
      const operands = await openOperands(bench, encoding, seed);
      expectNoDifferences(await findDifferences(operands, buildChecks(encoding)));
    },
  };
};

const createStoredCase = (encoding, seed) =>
{
  return {
    name: `values: strict types and records, ${encoding}`,
    run: async (bench) =>
    {
      const operands = await openOperands(bench, encoding, seed);
      await fillStrictTables(operands);
      const differences = await findDifferences(operands, buildStrictChecks(encoding));
      expectNoDifferences([...differences, ...(await findStoredDifferences(bench, operands))]);
    },
  };
};

const createSeekCase = (encoding, seed) =>
{
  return {
    name: `values: seeks for a rowid, ${encoding}`,
    run: async (bench) =>
    {
      const operands = await openOperands(bench, encoding, seed);
      const rows = landmarkRowids.map((rowid) => `(${rowid})`).join(', ');
      const fill = `CREATE TABLE landmarks(n INTEGER PRIMARY KEY); INSERT INTO landmarks VALUES ${rows};`;
      await expectAnswer(operands.sqlite, fill, '');
      expectNoDifferences(await findDifferences(operands, buildSeekChecks(encoding)));
    },
  };
};

// Each case has operands of its own.
export const valueCases = encodings.flatMap((encoding, i) => [
  createChecksCase('conversions', buildConversionChecks, encoding, 10 * i),
  createChecksCase('operators on one value', buildUnaryChecks, encoding, 10 * i + 1),
  createChecksCase('operators on two values', buildBinaryChecks, encoding, 10 * i + 2),
  createChecksCase('comparisons', buildComparisonChecks, encoding, 10 * i + 3),
  createStoredCase(encoding, 10 * i + 4),
  createSeekCase(encoding, 10 * i + 5),
]);
