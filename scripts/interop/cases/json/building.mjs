import {
  buildCall, buildOuterCall, buildSubtypeCall, createFunctionCases, createLimitCases,
} from '../../functions.mjs';
import { buildJsonb } from '../../json.mjs';
import { buildEdgeValues, encodeBlob, encodeText, pickOperand, takeBytesAs } from '../../values.mjs';
import { pickDamagedWord } from './damage.mjs';
import { pickJsonWord } from './reading.mjs';

const plainTexts = ['a', 'b', '', 'é', 'a"b', '\\', "it's", '\n\t\u{1}', '\0', 'x\0y', '@', ',', '}', '[1]', '{"a":1}'];

// As json() writes them, since the word of a text with the subtype of JSON has to be one it gives.
const jsonTexts = [
  ...['null', 'true', '7', '-1.5', '1e999', '"a"', '"x\\ny"', '"@,"', '"a\\"},{"', '[]', '{}', '[1,[2]]', '[[],{}]'],
  ...['{"a":[5]}', '{"a":1,"b":{"a":null}}', `["${'long '.repeat(24)}"]`],
];

export const pickJsonbWord = (random) =>
{
  return encodeBlob(buildJsonb(random));
};

// A value of SQL that becomes a part of JSON: of each type, and also a text of JSON with and without its subtype.
export const pickPartWord = (random, encoding) =>
{
  const picks = [
    () => 'null',
    () => `i:${random.pickBelow(100)}`,
    () => pickOperand(random, encoding),
    () => encodeText(random.pickFrom(plainTexts), encoding),
    () => takeBytesAs('j', encodeText(random.pickFrom(jsonTexts), encoding)),
    () => pickJsonbWord(random),
  ];

  // Most blobs are an error, which would leave little of a call with many of them.
  if (random.pickBelow(20) === 0)
  {
    return random.pickFrom([pickDamagedWord, pickJsonWord])(random, encoding);
  }

  const word = random.pickFrom(picks)();

  return word.startsWith('b:') && random.pickBelow(4) > 0 ? pickJsonbWord(random) : word;
};

export const pickLabelWord = (random, encoding) =>
{
  return random.pickBelow(8) === 0 ? pickOperand(random, encoding) : encodeText(random.pickFrom(plainTexts), encoding);
};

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
  const [name, ...words] = random.pickFrom([...calls.slice(0, 3), ...calls])();

  return { name: name, words: words };
};

const outerNames = ['json', 'jsonb', 'json_quote', 'json_array', 'jsonb_array', 'json_array_length', 'json_type'];

// The value or the subtype of the call, or the value of another function of JSON around it.
export const pickQuestionOver = (random, call) =>
{
  return random.pickFrom([
    ...[buildCall, buildCall, buildCall, buildSubtypeCall],
    (inner) => buildOuterCall(random.pickFrom(outerNames), inner),
  ])(call);
};

const buildRandomQuestions = (random, encoding) =>
{
  return Array.from({ length: 16000 }, () => pickQuestionOver(random, pickBuildingCall(random, encoding)));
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

// Characters that take one byte of a string, two, and six.
const fillings = ['a', '"', '\n', '\u{1}', 'é'];

// A text that fills an answer about up to the limit.
export const pickFillingWord = (random, encoding, limit) =>
{
  const unit = random.pickFrom(fillings);
  const [content] = JSON.stringify(unit).match(/(?<=^").*(?="$)/u);
  const most = Math.floor(limit / Buffer.byteLength(content));

  return encodeText(unit.repeat(Math.max(0, most - random.pickBelow(random.pickFrom([15, most])))), encoding);
};

const pickLimitedCalls = (random, encoding, limit) =>
{
  return Array.from({ length: 250 }, () =>
  {
    const filling = pickFillingWord(random, encoding, limit);
    const others = [filling, 'i:1', 'null', 'r:3fb999999999999a', encodeText('a', encoding), pickJsonbWord(random)];
    const words = [filling, random.pickFrom(others), random.pickFrom(others)].slice(0, 1 + random.pickBelow(3));
    const members = words.flatMap((word) => [encodeText('a', encoding), word]);
    const [name, ...values] = random.pickFrom([
      ['json_quote', filling],
      ...['json_array', 'jsonb_array'].map((array) => [array, ...words]),
      ...['json_object', 'jsonb_object'].flatMap((object) => [[object, ...members], [object, ...members.toReversed()]]),
    ]);

    return { name: name, words: values };
  });
};

export const jsonBuildingCases = [
  ...createFunctionCases(82300, [
    { name: 'JSON, building', buildQuestions: buildRandomQuestions },
    { name: 'JSON, building of edge values', buildQuestions: buildEdgeQuestions },
  ]),
  ...createLimitCases(82340, [{ name: 'JSON, building around the limit on the length', buildCalls: pickLimitedCalls }]),
];
