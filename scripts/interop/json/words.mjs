import { buildJsonb, damageJsonb, pickJsonbWord, pickJsonText, pickPath } from '../json.mjs';
import { damagedHexes, encodeBlob, encodeText, pickOperand, takeBytesAs, toHex } from '../values.mjs';

// The words that the calls of the functions of JSON get for their arguments, from random numbers.

export const pickPathWord = (random, encoding) =>
{
  return random.pickBelow(30) === 0 ? 'null' : encodeText(pickPath(random), encoding);
};

// A blob is read as a text where it is no JSONB.
export const encodeJson = (random, encoding, text) =>
{
  const word = encodeText(text, encoding);

  return random.pickBelow(6) === 0 ? takeBytesAs('b', word) : word;
};

export const pickJsonWord = (random, encoding) =>
{
  return encodeJson(random, encoding, pickJsonText(random));
};

// A text of JSON with bytes in it that are no characters.
export const pickDamagedText = (random, encoding) =>
{
  const parts = [...pickJsonText(random)].map((character) => toHex(encodeText(character, encoding)));
  const place = random.pickBelow(parts.length + 1);

  return `t:${parts.toSpliced(place, 0, random.pickFrom(damagedHexes[encoding])).join('')}`;
};

export const pickDamagedWord = (random) =>
{
  const damaged = damageJsonb(random, buildJsonb(random));

  return encodeBlob(damaged.length > 0 && random.pickBelow(3) === 0 ? damageJsonb(random, damaged) : damaged);
};

export const plainTexts = [
  'a', 'b', '', 'é', 'a"b', '\\', "it's", '\n\t\u{1}', '\0', 'x\0y', '@', ',', '}', '[1]', '{"a":1}',
];

// As json() writes them, since the word of a text with the subtype of JSON has to be one it gives.
const jsonTexts = [
  ...['null', 'true', '7', '-1.5', '1e999', '"a"', '"x\\ny"', '"@,"', '"a\\"},{"', '[]', '{}', '[1,[2]]', '[[],{}]'],
  ...['{"a":[5]}', '{"a":1,"b":{"a":null}}', `["${'long '.repeat(24)}"]`],
];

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

// JSON with a number of containers around the 1000 of JSON_MAX_DEPTH, of each kind, as { open, close, inner, step,
// count }: the container open comes count times around inner, and step leads into it.
export const buildDeepForms = () =>
{
  const depths = [998, 999, 1000, 1001, 1002];
  const forms = [
    { open: '[', close: ']', inner: '1', step: '[0]' },
    { open: '{"a":', close: '}', inner: '1', step: '.a' },
    { open: '[', close: ']', inner: '', step: '[#-1]' },
    { open: '{a:[', close: ']}', inner: '1', step: '.a[0]' },
  ];

  return forms.flatMap((form) =>
  {
    return depths.map((depth) => ({ ...form, count: Math.floor(depth / form.open.match(/[[{]/gu).length) }));
  });
};
