import { buildCall, buildSubtypeCall, createFunctionCases, createLimitCases } from '../../functions.mjs';
import { pickAbbreviation, pickJsonScalar, pickJsonText, pickPath } from '../../json.mjs';
import { damagedHexes, encodeReal, encodeText, pickOperand, takeBytesAs, toHex } from '../../values.mjs';

const wholeFunctions = ['json', 'jsonb', 'json_valid', 'json_error_position', 'json_pretty', 'json_type'];

// Each value of the flags of json_valid, also those it refuses.
const flagWords = [
  ...Array.from({ length: 18 }, (_, i) => `i:${i - 1}`),
  ...['null', encodeReal(2.9), `i:${2n ** 32n + 1n}`, 'b:33'],
];

const indents = ['', ' ', '\t', '--', 'é', '\0', ' \0 ', '\n'];

const pickWholeCall = (random, encoding, word) =>
{
  const calls = [
    () => [random.pickFrom(wholeFunctions), word],
    () => ['json_valid', word, random.pickFrom(flagWords)],
    () => ['json_pretty', word, random.pickFrom(['null', 'i:7', ...indents.map((text) => encodeText(text, encoding))])],
  ];
  const [name, ...words] = random.pickFrom([calls[0], ...calls])();

  return { name: name, words: words };
};

export const pickPathWord = (random, encoding) =>
{
  return random.pickBelow(30) === 0 ? 'null' : encodeText(pickPath(random), encoding);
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
const pickPathCall = (random, encoding, word) =>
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
  const [name, ...words] = random.pickFrom(calls)();

  return { name: name, words: words };
};

// A blob is read as a text where it is no JSONB.
const encodeJson = (random, encoding, text) =>
{
  const word = encodeText(text, encoding);

  return random.pickBelow(6) === 0 ? takeBytesAs('b', word) : word;
};

export const pickJsonWord = (random, encoding) =>
{
  return encodeJson(random, encoding, pickJsonText(random));
};

// The text with bytes in it that are no characters.
export const encodeDamaged = (random, encoding, text) =>
{
  const parts = [...text].map((character) => toHex(encodeText(character, encoding)));
  const place = random.pickBelow(parts.length + 1);

  return `t:${parts.toSpliced(place, 0, random.pickFrom(damagedHexes[encoding])).join('')}`;
};

// A value of any type, or a text that carries the subtype of JSON.
const pickSqlValue = (random, encoding) =>
{
  if (random.pickBelow(8) > 0)
  {
    return pickOperand(random, encoding);
  }

  return takeBytesAs('j', encodeText(random.pickFrom(['[1,[2]]', '{"a":[5]}', '"a"', '7', 'null']), encoding));
};

// The value or the subtype that sqlite3 gives for count calls, each picked for a word of JSON that pickWord gives.
export const buildJsonQuestions = (count, pickWord, pickCall) => (random, encoding) =>
{
  return Array.from({ length: count }, () =>
  {
    const call = pickCall(random, encoding, pickWord(random, encoding));

    return random.pickBelow(8) === 0 ? buildSubtypeCall(call) : buildCall(call);
  });
};

// A call of any function that reads JSON.
export const pickReadingCall = (random, encoding, word) =>
{
  return random.pickBelow(3) === 0 ? pickWholeCall(random, encoding, word) : pickPathCall(random, encoding, word);
};

const buildTopic = (name, count, pickWord, pickCall) =>
{
  return { name: `JSON, ${name}`, buildQuestions: buildJsonQuestions(count, pickWord, pickCall) };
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

const buildDeepQuestions = (_, encoding) =>
{
  return buildDeepForms().flatMap(({ open, close, inner, step, count }) =>
  {
    const word = encodeText(open.repeat(count) + inner + close.repeat(count), encoding);
    const path = encodeText(`$${step.repeat(count)}`, encoding);
    const shorter = encodeText(`$${step.repeat(count - 1)}`, encoding);

    return [
      ...[...wholeFunctions, 'json_array_length'].map((name) => ({ name: name, words: [word] })),
      ...['json_type', 'json_extract', 'jsonb_extract', '->', '->>', 'json_array_length'].flatMap((name) => [
        { name: name, words: [word, path] },
        { name: name, words: [word, shorter] },
      ]),
      { name: 'json_extract', words: [word, shorter, encodeText('$', encoding), 'null'] },
      { name: 'json_pretty', words: [word, encodeText('', encoding)] },
      { name: 'json_error_position', words: [encodeText(open.repeat(count), encoding)] },
    ];
  }).map(buildCall);
};

// What a text is filled with up to the limit: the content of a string, or elements with their comma.
const fillings = ['a', '"', '\n', 'é', '1', '[1],', '0x1,', '.5,', 'null,', "'\t',", '1e999,', '"a",'];

const pickLimitedCalls = (random, encoding, limit) =>
{
  return Array.from({ length: 250 }, () =>
  {
    const unit = random.pickFrom(fillings);
    const width = encoding === 'UTF-8' ? Buffer.byteLength(unit) : 2 * unit.length;
    const most = Math.floor(limit / width);
    const content = unit.repeat(Math.max(0, most - random.pickBelow(random.pickFrom([10, most]))));
    const isSeries = unit.endsWith(',');
    const quoted = `"${content.replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`;
    const word = encodeText(isSeries ? `[${content}]` : quoted, encoding);
    const paths = ['$', '$[0]', '$[1]'].map((path) => encodeText(path, encoding));
    // Each gives a text or a blob, since the lengths alone are compared.
    const [name, ...words] = random.pickFrom([
      ...['json', 'jsonb', 'json_pretty'].map((whole) => [whole, word]),
      ...['json_extract', 'jsonb_extract', '->', '->>'].map((extract) => [extract, word, paths[0]]),
      ...['json_extract', 'jsonb_extract'].map((extract) => [extract, word, ...paths]),
    ]);

    return { name: name, words: words };
  });
};

export const jsonReadingCases = [
  ...createFunctionCases(82000, [
    buildTopic('texts', 12000, pickJsonWord, pickWholeCall),
    buildTopic(
      'numbers and strings',
      12000,
      (random, encoding) => encodeJson(random, encoding, pickJsonScalar(random)),
      pickReadingCall,
    ),
    buildTopic('paths', 16000, pickJsonWord, pickPathCall),
    buildTopic(
      'texts with damaged characters',
      8000,
      (random, encoding) => encodeDamaged(random, encoding, pickJsonText(random)),
      pickReadingCall,
    ),
    buildTopic('values of SQL', 6000, pickSqlValue, pickReadingCall),
    { name: 'JSON, deep nesting', buildQuestions: buildDeepQuestions },
  ]),
  ...createLimitCases(82040, [{ name: 'JSON around the limit on the length', buildCalls: pickLimitedCalls }]),
];
