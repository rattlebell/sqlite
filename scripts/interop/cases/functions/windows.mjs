import { expectNoDifferences } from '../../differences.mjs';
import { buildWindowCall, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
import { buildEdgeValues, encodeReal, encodeText } from '../../values.mjs';

const QUESTIONS_PER_FUNCTION = 400;

const rankingNames = ['row_number', 'rank', 'dense_rank', 'percent_rank', 'cume_dist'];

// Rows whose keys rise, some of them in groups of peers.
const pickKeys = (random) =>
{
  const steps = Array.from({ length: 1 + random.pickBelow(16) }, () => random.pickFrom([0, 0, 1, 2]));

  return steps.map((_, i) => steps.slice(0, i + 1).reduce((sum, step) => sum + step, 0));
};

const pickFrame = (random) =>
{
  return {
    preceding: random.pickFrom([0, 1, 2, 3, 'unbounded']),
    following: random.pickFrom([0, 0, 1, 2, 4]),
    excludesCurrent: random.pickBelow(3) === 0,
  };
};

const buildQuestions = ({ random, name, argumentCount, buildRow }) =>
{
  return Array.from({ length: QUESTIONS_PER_FUNCTION }, () =>
    buildWindowCall({
      name: name,
      argumentCount: argumentCount,
      rows: pickKeys(random).map((key) => ({ key: key, words: buildRow() })),
      frame: pickFrame(random),
    }),
  );
};

const buildRankingQuestions = (random) =>
{
  return rankingNames.flatMap((name) =>
    buildQuestions({ random: random, name: name, argumentCount: 0, buildRow: () => [] }),
  );
};

// Each row brings its own number, of which ntile takes that of the first one.
const buildTileQuestions = (random, encoding) =>
{
  const taken = [
    ...['i:1', 'i:2', 'i:3', 'i:4', 'i:7', 'i:100', 'i:9223372036854775807'],
    ...[encodeReal(2.9), encodeText('3x', encoding)],
  ];
  const refused = ['i:0', 'i:-1', 'null', encodeReal(0.5), encodeText('x', encoding)];

  return buildQuestions({
    random: random,
    name: 'ntile',
    argumentCount: 1,
    buildRow: () => [random.pickFrom(random.pickBelow(10) === 0 ? refused : taken)],
  });
};

const buildPositionQuestions = (random, encoding) =>
{
  const edges = buildEdgeValues(encoding);
  const pickWord = () => random.pickFrom(['null', random.pickFrom(edges)]);
  const refusedRows = ['i:0', 'i:-1', 'null', encodeReal(1.5), encodeReal(2 ** 63), encodeText('x', encoding), 'b:31'];
  const takenRows = ['i:1', 'i:1', 'i:2', 'i:3', encodeReal(2), encodeText('2', encoding), 'i:9223372036854775807'];

  return [
    ...['first_value', 'last_value'].flatMap((name) =>
      buildQuestions({ random: random, name: name, argumentCount: 1, buildRow: () => [pickWord()] }),
    ),
    ...buildQuestions({
      random: random,
      name: 'nth_value',
      argumentCount: 2,
      buildRow: () => [pickWord(), random.pickFrom(random.pickBelow(30) === 0 ? refusedRows : takenRows)],
    }),
  ];
};

const topics = [
  { name: 'row numbers and ranks', buildAll: buildRankingQuestions },
  { name: 'ntile', buildAll: buildTileQuestions },
  { name: 'values of a row of the frame', buildAll: buildPositionQuestions },
];

// The place of a topic is part of its seed.
export const windowCases = encodings.flatMap((encoding, i) =>
  topics.map(({ name, buildAll }, j) => ({
    name: `functions: ${name}, ${encoding}`,
    run: async (bench) =>
    {
      const seed = 200 + 10 * i + j;
      bench.steps.push(`seed ${seed}`);
      const programs = await openFunctions(bench, { encoding: encoding });
      expectNoDifferences(await findAnswerDifferences(programs, buildAll(createRandom(seed), encoding)));
    },
  })),
);
