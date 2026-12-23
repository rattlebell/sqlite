import { createFunctionCases, pickWindowQuestion } from '../../functions.mjs';
import { buildEdgeValues, encodeReal, encodeText } from '../../values.mjs';

const QUESTIONS_PER_FUNCTION = 400;

const rankingNames = ['row_number', 'rank', 'dense_rank', 'percent_rank', 'cume_dist'];

const buildQuestions = ({ random, name, argumentCount, buildRow }) =>
{
  const call = { name: name, argumentCount: argumentCount };

  return Array.from({ length: QUESTIONS_PER_FUNCTION }, () => pickWindowQuestion(random, call, buildRow));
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

export const windowCases = createFunctionCases(200, [
  { name: 'row numbers and ranks', buildQuestions: buildRankingQuestions },
  { name: 'ntile', buildQuestions: buildTileQuestions },
  { name: 'values of a row of the frame', buildQuestions: buildPositionQuestions },
]);
