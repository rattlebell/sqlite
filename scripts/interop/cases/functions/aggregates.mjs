import { expectNoDifferences } from '../../differences.mjs';
import { buildAggregateCall, buildWindowCall, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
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

const pickLength = (random) =>
{
  return random.pickFrom([0, 1, 2, 3, 5, 8, 13]);
};

const pickFrame = (random) =>
{
  return {
    preceding: random.pickFrom([0, 0, 1, 2, 3, 5, 'unbounded']),
    following: random.pickFrom([0, 0, 0, 1, 2, 4]),
    excludesCurrent: random.pickBelow(5) === 0,
  };
};

// One question over a group, or over a window where there is a row to give an answer for.
const buildQuestion = ({ random, call, isOverWindow, pickRow }) =>
{
  const rows = Array.from({ length: pickLength(random) + (isOverWindow ? 1 : 0) }, pickRow);

  return isOverWindow
    ? buildWindowCall({ ...call, rows: rows.map((words, i) => ({ key: i, words: words })), frame: pickFrame(random) })
    : buildAggregateCall({ ...call, rows: rows });
};

// Questions over groups and over windows of the values of each pool. pickCall gives the function with the number of
// its arguments, and buildRow makes the words of the arguments from a picked value.
const buildQuestions = ({ random, encoding, pickCall, buildRow }) =>
{
  return Object.values(buildPools(encoding)).flatMap((pickPool) =>
    Array.from({ length: GROUPS_PER_POOL + WINDOWS_PER_POOL }, (_, i) =>
    {
      const [call, pool] = [pickCall(), pickPool(random)];

      return buildQuestion({
        random: random,
        call: call,
        isOverWindow: i >= GROUPS_PER_POOL,
        pickRow: () => buildRow(random.pickFrom(pool), call),
      });
    }),
  );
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

const topics = [
  { name: 'sum, total, and avg', buildAll: buildSumQuestions },
  { name: 'count', buildAll: buildCountQuestions },
  { name: 'min and max', buildAll: buildExtremeQuestions },
  { name: 'group_concat and string_agg', buildAll: buildConcatenationQuestions },
  { name: 'median and the percentiles', buildAll: buildPercentileQuestions, isSame: isSamePercentile },
];

// The place of a topic is part of its seed.
export const aggregateCases = encodings.flatMap((encoding, i) =>
  topics.map(({ name, buildAll, isSame }, j) => ({
    name: `functions: ${name}, ${encoding}`,
    run: async (bench) =>
    {
      const seed = 100 + 10 * i + j;
      bench.steps.push(`seed ${seed}`);
      const programs = await openFunctions(bench, { encoding: encoding });
      expectNoDifferences(await findAnswerDifferences(programs, buildAll(createRandom(seed), encoding), isSame));
    },
  })),
);
