import { buildAggregateCall, createFunctionCases, pickWindowQuestion } from '../../functions.mjs';
import { buildEdgeValues, collations, encodeReal, encodeText, pickOperand } from '../../values.mjs';

const GROUPS_PER_POOL = 300;
const WINDOWS_PER_POOL = 300;

// Where a sum of integers overflows, comes back, or is too large for a real to hold each integer.
const integerWords = [
  ...[2n ** 63n - 1n, 2n ** 63n - 2n, 2n ** 62n, 2n ** 53n + 1n, 2n ** 52n, 2n ** 52n - 1n, 16384n, 3n, 1n, 0n],
  ...[-(2n ** 63n), -(2n ** 63n) + 1n, -(2n ** 62n), -(2n ** 53n) - 1n, -(2n ** 52n), -1n, -5n],
].map((number) => `i:${number}`);

// Of sizes so far apart that the error a sum carries along decides its last bits.
const realWords = [
  ...[1e300, -1e300, 1e308, -1e308, 1e16, -1e16, 9007199254740993, 1e-300, 5e-324, 0.1, 0.2, 0.3, -0.7, 1, 1.5],
  ...[0, -0, 1 / 3, 1e100, 3.0000000000000004],
].map(encodeReal);

const infiniteWords = [Infinity, -Infinity].map(encodeReal);

// Each pool of values leads a sum another way, and picking from all of them at once would hide most of the ways.
const buildPools = (encoding) =>
{
  const textWords = ['1', '2.5', ' 7 ', '3abc', 'abc', '', '9223372036854775807', '1e400', 'a', 'A', 'a ', 'b\0c'].map(
    (text) => encodeText(text, encoding),
  );
  const edges = buildEdgeValues(encoding);

  return {
    integers: () => integerWords,
    reals: () => realWords,
    'integers and reals': () => [...integerWords, ...realWords, 'null'],
    infinities: () => [...infiniteWords, ...realWords, 'i:1'],
    'numbers and texts': () => ['i:1', 'i:-2', encodeReal(0.1), 'null', ...textWords, 'b:31', 'b:3132ff', 'b:00'],
    edges: () => edges,
    random: (random) => Array.from({ length: 12 }, () => pickOperand(random, encoding)),
  };
};

const pickGroupQuestion = (random, call, pickRow) =>
{
  const rowCount = random.pickFrom([0, 1, 2, 3, 5, 8, 13]);

  return buildAggregateCall({ ...call, rows: Array.from({ length: rowCount }, pickRow) });
};

// Questions over groups and over windows of the values of each pool. pickCall gives the function with the number of
// its arguments, and buildRow makes the words of the arguments from a picked value.
const buildQuestions = ({ random, encoding, pickCall, buildRow }) =>
{
  const pickQuestions = (count, pickQuestion, pickPool) => Array.from({ length: count }, () =>
  {
    const [call, pool] = [pickCall(), pickPool(random)];

    return pickQuestion(random, call, () => buildRow(random.pickFrom(pool), call));
  });

  return Object.values(buildPools(encoding)).flatMap((pickPool) => [
    ...pickQuestions(GROUPS_PER_POOL, pickGroupQuestion, pickPool),
    ...pickQuestions(WINDOWS_PER_POOL, pickWindowQuestion, pickPool),
  ]);
};

const buildSumQuestions = (random, encoding) =>
{
  return buildQuestions({
    random: random,
    encoding: encoding,
    pickCall: () => ({ name: random.pickFrom(['sum', 'sum', 'total', 'avg']), argumentCount: 1 }),
    buildRow: (word) => [word],
  });
};

const buildCountQuestions = (random, encoding) =>
{
  return buildQuestions({
    random: random,
    encoding: encoding,
    pickCall: () => ({ name: 'count', argumentCount: random.pickBelow(2) }),
    buildRow: (word, call) => (call.argumentCount === 0 ? [] : [word]),
  });
};

const buildExtremeQuestions = (random, encoding) =>
{
  // Many values that are equal to another one, of which one has to win.
  const equalWords = [
    ...['i:1', 'i:0', ...[1, 0, -0].map(encodeReal)],
    ...['a', 'A', 'a '].map((text) => encodeText(text, encoding)),
  ];

  return buildQuestions({
    random: random,
    encoding: encoding,
    pickCall: () => ({
      name: random.pickFrom(['min', 'max']),
      argumentCount: 1,
      collation: random.pickFrom(collations),
    }),
    buildRow: (word) => [random.pickBelow(3) === 0 ? random.pickFrom(equalWords) : word],
  });
};

const buildConcatenationQuestions = (random, encoding) =>
{
  const separators = [
    ...['', ',', ', ', '--', 'é', String.fromCodePoint(0x1f642), '\0'].map((text) => encodeText(text, encoding)),
    ...['null', 'i:12', encodeReal(0.5), 'b:ff00'],
  ];

  return buildQuestions({
    random: random,
    encoding: encoding,
    pickCall: () =>
    {
      const [name, argumentCount] = random.pickFrom([
        ['group_concat', 1],
        ['group_concat', 2],
        ['string_agg', 2],
      ]);

      return {
        name: name,
        argumentCount: argumentCount,
        // Each row picks from them: half of the groups have one separator, as in most statements.
        separators: random.pickFrom([separators, [random.pickFrom(separators)]]),
      };
    },
    buildRow: (word, call) => [word, random.pickFrom(call.separators)].slice(0, call.argumentCount),
  });
};

const buildFractionWords = (name, encoding) =>
{
  const scale = name === 'percentile' ? 100 : 1;
  const encodeFraction = (fraction) => encodeReal(fraction * scale);

  return {
    taken: [
      ...[0, 0.25, 0.5, 0.501, 1 / 3, 0.9, 1].map(encodeFraction),
      ...['i:0', 'i:1', encodeText('0.5', encoding)],
    ],
    refused: [...[-0.01, 1.01].map(encodeFraction), 'null', encodeText('x', encoding), 'b:30', 'i:101'],
  };
};

const buildPercentileQuestions = (random, encoding) =>
{
  return buildQuestions({
    random: random,
    encoding: encoding,
    pickCall: () =>
    {
      const name = random.pickFrom(['median', 'percentile', 'percentile_cont', 'percentile_disc']);
      const { taken, refused } = buildFractionWords(name, encoding);

      return {
        name: name,
        argumentCount: name === 'median' ? 1 : 2,
        fraction: random.pickFrom(taken),
        others: [...taken, ...refused],
      };
    },
    buildRow: (word, call) =>
    {
      const fraction = random.pickBelow(40) === 0 ? random.pickFrom(call.others) : call.fraction;

      return [word, fraction].slice(0, call.argumentCount);
    },
  });
};

// Of 0.0 and -0.0 either one can stand first among the sorted numbers: SQLite sorts them as they lie.
const isSamePercentile = (expected, actual) =>
{
  const withoutSignOfZero = (answer) => answer.replaceAll('r:8000000000000000', 'r:0000000000000000');

  return withoutSignOfZero(expected) === withoutSignOfZero(actual);
};

export const aggregateCases = createFunctionCases(100, [
  { name: 'sum, total, and avg', buildQuestions: buildSumQuestions },
  { name: 'count', buildQuestions: buildCountQuestions },
  { name: 'min and max', buildQuestions: buildExtremeQuestions },
  { name: 'group_concat and string_agg', buildQuestions: buildConcatenationQuestions },
  { name: 'median and the percentiles', buildQuestions: buildPercentileQuestions, isSame: isSamePercentile },
]);
