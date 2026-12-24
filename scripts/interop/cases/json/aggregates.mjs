import {
  buildAggregateCall, buildAggregateSubtypeCall, createFunctionCases, createLimitCases, pickWindowQuestion,
} from '../../functions.mjs';
import { encodeText } from '../../values.mjs';
import { pickFillingWord, pickLabelWord, pickPartWord } from './building.mjs';

const pickAggregate = (random) =>
{
  const [kind, argumentCount] = random.pickFrom([['array', 1], ['object', 2]]);

  return { name: `${random.pickFrom(['json', 'jsonb'])}_group_${kind}`, argumentCount: argumentCount };
};

// Strings with what the search for the end of the first element, or for one without a label, could take for JSON.
const trickyTexts = ['@', ',@', '"', '\\', '\\"', '",', '[', ']', '{"', '}', ':@,', 'a"@"b', ',', '\u{1}@'];

// Few values in a group that stand for an error, since one ends the group.
const pickPart = (random, encoding) =>
{
  const word = pickPartWord(random, encoding);
  const mayFail = word.startsWith('b:') && random.pickBelow(3) > 0;

  return mayFail ? encodeText(random.pickFrom(trickyTexts), encoding) : word;
};

const buildRow = (random, encoding, { argumentCount }) =>
{
  const pickLabel = random.pickFrom([
    () => 'null',
    () => pickLabelWord(random, encoding),
    () => encodeText(random.pickFrom(trickyTexts), encoding),
  ]);

  return [...(argumentCount === 2 ? [pickLabel()] : []), pickPart(random, encoding)];
};

const buildGroupQuestions = (random, encoding) =>
{
  return Array.from({ length: 6000 }, () =>
  {
    const aggregate = pickAggregate(random);
    const rowCount = random.pickFrom([0, 1, 1, 2, 3, 5, 8, 13]);
    const rows = Array.from({ length: rowCount }, () => buildRow(random, encoding, aggregate));
    const buildQuestion = random.pickBelow(5) === 0 ? buildAggregateSubtypeCall : buildAggregateCall;

    return buildQuestion({ ...aggregate, rows: rows });
  });
};

const buildWindowQuestions = (random, encoding) =>
{
  return Array.from({ length: 8000 }, () =>
  {
    const aggregate = pickAggregate(random);

    return pickWindowQuestion(random, aggregate, () => buildRow(random, encoding, aggregate));
  });
};

const pickLimitedCalls = (random, encoding, limit) =>
{
  return Array.from({ length: 120 }, () =>
  {
    const aggregate = pickAggregate(random);
    const rowCount = 1 + random.pickBelow(6);
    const rows = Array.from({ length: rowCount }, () =>
    {
      const filling = pickFillingWord(random, encoding, Math.ceil(limit / rowCount));

      return [random.pickFrom([filling, 'i:1', 'null']), random.pickFrom([filling, 'i:1', 'r:3fb999999999999a'])];
    });

    return { ...aggregate, rows: rows.map((words) => words.slice(-aggregate.argumentCount)) };
  });
};

// The statement that asks for an aggregate has no room under the smallest of the usual limits.
const limits = [70, 71, 99, 100, 101, 102, 128, 200, 300, 1199, 1200, 1201, 2500];

export const jsonAggregateCases = [
  ...createFunctionCases(82400, [
    { name: 'JSON, aggregates over groups', buildQuestions: buildGroupQuestions },
    { name: 'JSON, aggregates over windows', buildQuestions: buildWindowQuestions },
  ]),
  ...createLimitCases(82440, [
    { name: 'JSON, aggregates around the limit on the length', limits: limits, buildCalls: pickLimitedCalls },
  ]),
];
