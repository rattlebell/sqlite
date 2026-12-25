import { buildCall, createFunctionCases, createLimitCases, toCall } from '../../functions.mjs';
import { pickJsonbWord } from '../../json.mjs';
import { pickFillingWord, pickPartWord, plainTexts } from '../../json/words.mjs';
import { buildJsonTopic } from '../../random-calls.mjs';
import { buildEdgeValues, encodeText } from '../../values.mjs';

const pickBuildingCall = (random, encoding) =>
{
  const pickParts = (count) => Array.from({ length: count }, () => pickPartWord(random, encoding));
  const pickMembers = (count) => pickParts(count).flatMap((word) =>
  {
    return [random.pickBelow(30) === 0 ? word : encodeText(random.pickFrom(plainTexts), encoding), word];
  });
  const calls = [
    () => ['json_quote', ...pickParts(1)],
    () => [random.pickFrom(['json_array', 'jsonb_array']), ...pickParts(random.pickBelow(6))],
    () => [random.pickFrom(['json_object', 'jsonb_object']), ...pickMembers(random.pickBelow(5))],
    () => [random.pickFrom(['json_object', 'jsonb_object']), ...pickParts(random.pickBelow(4))],
  ];

  return toCall(random.pickFrom([...calls.slice(0, 3), ...calls])());
};

const buildEdgeQuestions = (_, encoding) =>
{
  return buildEdgeValues(encoding).flatMap((word) => [
    { name: 'json_quote', words: [word] },
    { name: 'json_array', words: [word, word] },
    { name: 'jsonb_array', words: [word] },
    { name: 'json_object', words: [word, word] },
    { name: 'jsonb_object', words: [encodeText('a', encoding), word] },
  ]).map(buildCall);
};

const pickLimitedCalls = (random, encoding, limit) =>
{
  return Array.from({ length: 250 }, () =>
  {
    const filling = pickFillingWord(random, encoding, limit);
    const others = [filling, 'i:1', 'null', 'r:3fb999999999999a', encodeText('a', encoding), pickJsonbWord(random)];
    const words = [filling, random.pickFrom(others), random.pickFrom(others)].slice(0, 1 + random.pickBelow(3));
    const members = words.flatMap((word) => [encodeText('a', encoding), word]);

    return toCall(random.pickFrom([
      ['json_quote', filling],
      ...['json_array', 'jsonb_array'].map((array) => [array, ...words]),
      ...['json_object', 'jsonb_object'].flatMap((object) => [[object, ...members], [object, ...members.toReversed()]]),
    ]));
  });
};

export const jsonBuildingCases = [
  ...createFunctionCases(82300, [
    buildJsonTopic('building', 16000, pickBuildingCall),
    { name: 'JSON, building of edge values', buildQuestions: buildEdgeQuestions },
  ]),
  ...createLimitCases(82340, [{ name: 'JSON, building around the limit on the length', buildCalls: pickLimitedCalls }]),
];
