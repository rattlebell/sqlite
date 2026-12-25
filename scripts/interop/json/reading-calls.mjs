import { toCall } from '../functions.mjs';
import { pickAbbreviation } from '../json.mjs';
import { encodeReal, encodeText } from '../values.mjs';
import { pickPathWord } from './words.mjs';

// Random calls of the functions that read JSON, over a word that holds it.

export const wholeFunctions = ['json', 'jsonb', 'json_valid', 'json_error_position', 'json_pretty', 'json_type'];

// Each value of the flags of json_valid, also those it refuses.
const flagWords = [
  ...Array.from({ length: 18 }, (_, i) => `i:${i - 1}`),
  ...['null', encodeReal(2.9), `i:${2n ** 32n + 1n}`, 'b:33'],
];

const indents = ['', ' ', '\t', '--', 'é', '\0', ' \0 ', '\n'];

export const pickWholeCall = (random, encoding, word) =>
{
  const calls = [
    () => [random.pickFrom(wholeFunctions), word],
    () => ['json_valid', word, random.pickFrom(flagWords)],
    () => ['json_pretty', word, random.pickFrom(['null', 'i:7', ...indents.map((text) => encodeText(text, encoding))])],
  ];

  return toCall(random.pickFrom([calls[0], ...calls])());
};

const pickOperandOfArrow = (random, encoding) =>
{
  const operands = [
    () => pickPathWord(random, encoding),
    () => encodeText(pickAbbreviation(random), encoding),
    () => `i:${random.pickBelow(9) - 4}`,
    () => random.pickFrom([encodeReal(0), encodeReal(1.5), `i:${-(2n ** 63n)}`, 'b:61', 'b:245b305d', 'null']),
  ];

  return random.pickFrom([...operands.slice(0, 3), ...operands])();
};

// A call of a function that follows paths into the JSON of word.
export const pickPathCall = (random, encoding, word) =>
{
  const pickPaths = (count) => Array.from({ length: count }, () => pickPathWord(random, encoding));
  const extract = random.pickFrom(['json_extract', 'json_extract', 'jsonb_extract']);
  const calls = [
    () => ['json_type', word, ...pickPaths(1)],
    () => ['json_array_length', word, ...pickPaths(random.pickBelow(4) === 0 ? 0 : 1)],
    () => [extract, word, ...pickPaths(1)],
    () => [extract, word, ...pickPaths(random.pickBelow(5))],
    () => [random.pickFrom(['->', '->>']), word, pickOperandOfArrow(random, encoding)],
  ];

  return toCall(random.pickFrom(calls)());
};

// A call of any function that reads JSON.
export const pickReadingCall = (random, encoding, word) =>
{
  return random.pickBelow(3) === 0 ? pickWholeCall(random, encoding, word) : pickPathCall(random, encoding, word);
};
