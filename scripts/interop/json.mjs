import { encodeBlob } from './values.mjs';

// JSON for the cases over the functions of JSON: random texts and paths, and JSONB, built by hand and random, whole and
// damaged.

const toUnicodeEscape = (digits) =>
{
  return ['\\', 'u', digits].join('');
};

const pickDigits = (random, mostDigits) =>
{
  return Array.from({ length: 1 + random.pickBelow(mostDigits) }, () => random.pickBelow(10)).join('');
};

const plainNumbers = [
  ...['0', '-0', '1', '-1', '12', '9007199254740993', '0.0', '-0.0', '1.0', '0.1', '1.50', '-12.75', '1e3', '1E+3'],
  ...['1.5e-3', '-2e0', '0e0', '1e400', '-1e400', '1e-400', '5e-324', '1.7976931348623157e308'],
  ...['9223372036854775807', '9223372036854775808', '-9223372036854775808', '-9223372036854775809'],
  ...['1152921504606846975', '1152921504606846976', '11529215046068469760', '18446744073709551615'],
  ...['18446744073709551616', '184467440737095516160000001', '123456789012345678901234567890'],
];

const json5Numbers = [
  ...['+1', '+0.5', '.5', '-.5', '+.5', '5.', '-5.', '5.e3', '.5e-3', '0.', '-0.', '0.e1'],
  ...['0x0', '0x1F', '-0Xff', '+0x10', '0x7fffffffffffffff', '0x8000000000000000', '-0x8000000000000000'],
  ...['0xffffffffffffffff', '-0x8000000000000001', '0x10000000000000000', '0xfffffffffffffffffffffffffffff'],
  ...['Infinity', '-Infinity', '+Infinity', 'inf', '-inf', '+INF', 'INFINITY', 'NaN', 'nan', 'QNaN', 'snan'],
];

const brokenNumbers = [
  ...['01', '-01', '+01', '00', '1.2.3', '1e', '1e+', '1e5e5', '1.e', '.', '-', '+', '-.', '+.e1', '..5', '5..', '0x'],
  ...['0xg', '-0x', '1e1.5', '--1', '-NaN', '+nan', '1a', '1_000', 'infinite', 'Infinityx', '-infin', '1e-', '.e5'],
];

const pickRandomNumber = (random) =>
{
  const fraction = random.pickFrom(['', '', '.', `.${pickDigits(random, 20)}`]);
  const exponent = random.pickFrom(['', '', `e${random.pickBelow(700) - 350}`, `E+${random.pickBelow(30)}`]);

  return `${random.pickFrom(['', '-'])}${1 + random.pickBelow(9)}${pickDigits(random, 21)}${fraction}${exponent}`;
};

// Pieces of a string in quotes, each with what JSON says of it.
const plainPieces = [
  ...['a', 'b', 'ab', 'x y', '0', '.', '[', ']', '{', '}', ',', ':', '/', '$', '\u{7f}', 'é', '中', '\u{1f642}'],
  ...['a long text of more than eleven characters', '\u{2028}', '\u{ffff}'],
];
const escapePieces = [
  ...['\\"', '\\\\', '\\/', '\\b', '\\f', '\\n', '\\r', '\\t'],
  ...['0041', '0061', '00e9', '0000', '001f', '4e2d', 'D83D', 'dc00', 'ffff'].map(toUnicodeEscape),
  toUnicodeEscape('d83d') + toUnicodeEscape('de42'),
  // The pair of the character that SQLite takes for an escape without a meaning.
  toUnicodeEscape('da26') + toUnicodeEscape('dd99'),
];
const json5Pieces = [
  ...["'", "\\'", '\\v', '\\0', '\\x41', '\\x61', '\\xE9', '\\x00', '\\\n', '\\\r', '\\\r\n', '\\\u{2028}'],
  ...['\\\u{2029}', '\\\n\\\n', '\\\na', '\\\né', '\\\n\\a', '\t', '\n', '\u{1}', '\u{1f}', '\\\r\\n'],
];
const brokenPieces = ['\\q', '\\x4', '\\xg0', '\\01', '\\', '"', '\\\u{2027}', '\\é', '\0', toUnicodeEscape('99')];

const labels = ['a', 'b', 'aa', 'A', 'é', '', 'a b', 'x.y', '[0]', 'a"b', "a'b", 'true', '0', '\u{1f642}'];

const plainBlanks = ['', '', '', '', '', ' ', '\n', '\t', '\r\n', '   '];
const json5Blanks = [
  ...['/* c */', '/**/', '// c\n', '// c\r', '//\u{2028}', '\v', '\f', '\u{a0}', '\u{1680}', '\u{2000}', '\u{200a}'],
  ...['\u{2029}', '\u{202f}', '\u{205f}', '\u{3000}', '\u{feff}', ' /*/ */ '],
];
const brokenBlanks = ['/', '/*', '/* c', '/*/', '\u{200b}', '\u{85}', '#', '// c'];

// One of the makers of a value, of which the first two make a container. That comes often while there is depth left for
// what it holds, and else never.
const pickNested = (random, makers, depth) =>
{
  const containers = makers.slice(0, 2);

  return random.pickFrom(depth > 0 ? [...makers, ...containers, ...containers] : makers.slice(2));
};

// Pieces are plain JSON, but one in rareness is of JSON5, and one in the square of it is broken.
const createWriter = (random, rareness) =>
{
  const pick = (plain, json5, broken) =>
  {
    if (random.pickBelow(rareness) > 0)
    {
      return random.pickFrom(plain);
    }

    return random.pickFrom(random.pickBelow(rareness) > 0 ? json5 : broken);
  };

  const pickBlank = () => pick(plainBlanks, json5Blanks, brokenBlanks);

  const quote = (content) =>
  {
    const mark = pick(['"'], ["'"], ['`', '']);

    return `${mark}${content}${mark}`;
  };

  const writeString = () =>
  {
    const pieces = Array.from({ length: random.pickBelow(4) }, () =>
    {
      return pick([...plainPieces, ...escapePieces], json5Pieces, brokenPieces);
    });

    return quote(pieces.join(''));
  };

  const writeLabel = () =>
  {
    const label = random.pickFrom(labels);
    const escaped = label.replaceAll('"', '\\"');
    const codes = [...label].map((character) => character.codePointAt(0).toString(16).padStart(4, '0'));
    const written = [
      () => quote(escaped),
      () => quote(escaped),
      () => quote(escaped),
      () => quote(codes.map(toUnicodeEscape).join('')),
      () => writeString(),
    ];

    // A name without quotes is JSON5, also where it holds escapes or is a word of JSON.
    const names = [label, 'null', 'NaN', `a${toUnicodeEscape('0062')}`, toUnicodeEscape('0061'), '_$1é', '1'];

    return random.pickBelow(rareness) > 0 ? random.pickFrom(written)() : random.pickFrom(names);
  };

  const writeNumber = () =>
  {
    return random.pickBelow(3) === 0 ? pickRandomNumber(random) : pick(plainNumbers, json5Numbers, brokenNumbers);
  };

  const writeSeries = (open, close, writeItem) =>
  {
    const items = Array.from({ length: random.pickBelow(5) }, writeItem);
    const end = pick([''], [','], [',,', ':', ';']);

    return `${open}${pickBlank()}${items.join(`${pickBlank()},${pickBlank()}`)}${pickBlank()}${end}${close}`;
  };

  const writeValue = (depth) =>
  {
    const writers = [
      () => writeSeries('[', ']', () => writeValue(depth - 1)),
      () => writeSeries('{', '}', () => `${writeLabel()}${pickBlank()}:${pickBlank()}${writeValue(depth - 1)}`),
      writeNumber,
      writeString,
      () => pick(['true', 'false', 'null'], ['NaN', 'Infinity'], ['True', 'nul', 'truex', 'undefined', '']),
    ];

    return pickNested(random, writers, depth)();
  };

  return { pickBlank: pickBlank, writeNumber: writeNumber, writeString: writeString, writeValue: writeValue };
};

// The text with one character left out, put in, or doubled, or without its end.
const breakText = (random, text) =>
{
  const characters = [...text];
  const place = random.pickBelow(characters.length + 1);
  const intruder = random.pickFrom([...'{}[]",:\'\\/*+-.0eExuntf \n', '\0', 'é', '\u{a0}']);
  const changes = [
    () => characters.toSpliced(place, 1),
    () => characters.toSpliced(place, 0, intruder),
    () => characters.toSpliced(place, 1, intruder),
    () => characters.slice(0, place),
    () => characters.toSpliced(place, 0, ...characters.slice(place, place + 3)),
  ];

  return random.pickFrom(changes)().join('');
};

// A text that is JSON, JSON5, or nearly one of them.
export const pickJsonText = (random) =>
{
  const writer = createWriter(random, random.pickFrom([4, 12, 1000]));
  const text = `${writer.pickBlank()}${writer.writeValue(random.pickBelow(5))}${writer.pickBlank()}`;

  return random.pickBelow(4) === 0 ? breakText(random, text) : text;
};

// A number or a string alone or in an array, of every form alike.
export const pickJsonScalar = (random) =>
{
  const writer = createWriter(random, 2);
  const scalar = random.pickFrom([writer.writeNumber, writer.writeString])();

  return random.pickFrom([scalar, `[${scalar}]`]);
};

// No step ends a line, not even for the reader of the answers, since the error of a wrong path holds the path.
const pathSteps = [
  ...['.a', '.a', '.b', '.aa', '.A', '.é', '."a"', '."a b"', '."x.y"', '."[0]"', '."a\\"b"', ".a'b", '.true', '.0'],
  ...[`."${toUnicodeEscape('0061')}"`, `.${toUnicodeEscape('0061')}`, '."\\x61"', '."\u{1f642}"'],
  ...['[0]', '[0]', '[0]', '[1]', '[2]', '[3]', '[#-1]', '[#-1]', '[#-2]', '[#-9]', '[#]', '[00]', '[01]', '."\\q"'],
  ...['[4294967295]', '[4294967296]', '[99999999999999999999999]', '[#-0]', '[#-99999999999999999999999]', '.""'],
];
const brokenSteps = [
  ...['.', '..a', '[', ']', '[]', '[a]', '[-1]', '[#-]', '[#-a]', '[#+1]', '[ 0]', '[0', '[0 ]', '["a"]', '."a', 'a'],
  ...[' ', '$', '*', '."a"b', '.[0]', '."a\\"', '."a\\', '[##]', '\0', '.\0a'],
];

const pickSteps = (random) =>
{
  return Array.from({ length: random.pickBelow(4) }, () =>
  {
    return random.pickFrom(random.pickBelow(12) === 0 ? brokenSteps : pathSteps);
  });
};

// A path with its $, now and then a wrong one.
export const pickPath = (random) =>
{
  return `${random.pickBelow(40) === 0 ? random.pickFrom(['', 'a', ' $', '@']) : '$'}${pickSteps(random).join('')}`;
};

// What -> and ->> take beside a path as a text.
const abbreviations = [
  ...labels,
  ...['a_b', '[1]', '[#-1]', '[#]', '[a]', '[]', '[', '[0', '1', '-1', 'a.b', 'a\\', 'a"', '"a"', '.a', 'é b'],
  toUnicodeEscape('0061'),
];

export const pickAbbreviation = (random) =>
{
  return random.pickFrom(abbreviations);
};

// The codes of the types of JSONB.
export const elementTypes = {
  ...{ null: 0, true: 1, false: 2, integer: 3, integer5: 4, real: 5, real5: 6 },
  ...{ text: 7, escaped: 8, text5: 9, raw: 10, array: 11, object: 12 },
};

// The headers by their length in bytes, with the greatest size each can have. The upper half of the first byte is the
// size itself, or the code that says how many bytes with the size follow.
const headerForms = [
  { length: 1, mostSize: 11 },
  { length: 2, code: 12, mostSize: 0xff },
  { length: 3, code: 13, mostSize: 0xffff },
  { length: 5, code: 14, mostSize: 0xffff_ffff },
  { length: 9, code: 15, mostSize: 0xffff_ffff },
];

const findHeaderForms = (size) =>
{
  return headerForms.filter(({ mostSize }) => size <= mostSize);
};

// The element of the type with the payload. Its header is the shortest one, or as long as headerLength says, since a
// longer header than it needs is JSONB too.
export const wrapJsonb = (type, payload, headerLength) =>
{
  const size = payload.length;
  const forms = findHeaderForms(size);
  const form = headerLength === undefined ? forms[0] : forms.find(({ length }) => length === headerLength);

  if (form === undefined)
  {
    throw new Error(`no header of ${headerLength} bytes has the size ${size}`);
  }

  const sizeBytes = Buffer.alloc(8);
  sizeBytes.writeUInt32BE(size, 4);

  return Buffer.concat([
    Buffer.from([((form.code ?? size) << 4) | type]),
    sizeBytes.subarray(sizeBytes.length + 1 - form.length),
    payload,
  ]);
};

// The label a of an object.
export const labelA = wrapJsonb(elementTypes.text, Buffer.from('a'));

// The number 1 in depth containers of the type, each with the prefix ahead of what it holds and a header of
// headerLength bytes, as wrapJsonb takes it.
export const nestJsonb = (depth, type, prefix, headerLength) =>
{
  return Array.from({ length: depth }).reduce((held) =>
  {
    return wrapJsonb(type, Buffer.concat([prefix, held]), headerLength);
  }, wrapJsonb(elementTypes.integer, Buffer.from('1')));
};

// Every first byte an element can have, sound or not, in hex.
export const firstBytes = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

const buildElement = (random, type, payload) =>
{
  const forms = findHeaderForms(payload.length);

  if (forms[0].length === 1 && random.pickBelow(6) > 0)
  {
    return wrapJsonb(type, payload);
  }

  const longerForms = forms.filter(({ length }) => length > 1);
  const { length } = random.pickBelow(6) > 0 ? longerForms[0] : random.pickFrom(longerForms);

  return wrapJsonb(type, payload, length);
};

const buildTextElement = (random) =>
{
  const { type, pieces } = random.pickFrom([
    { type: elementTypes.text, pieces: plainPieces },
    { type: elementTypes.escaped, pieces: [...plainPieces, ...escapePieces] },
    { type: elementTypes.text5, pieces: [...escapePieces, ...json5Pieces, '"'] },
    { type: elementTypes.raw, pieces: [...plainPieces, ...json5Pieces, ...brokenPieces] },
  ]);
  const content = Array.from({ length: random.pickBelow(4) }, () => random.pickFrom(pieces)).join('');

  return buildElement(random, type, Buffer.from(content));
};

const buildLabelElement = (random) =>
{
  const label = random.pickFrom(labels);
  const types = label.includes('"') ? [elementTypes.raw] : [elementTypes.text, elementTypes.escaped, elementTypes.raw];

  return random.pickBelow(8) === 0
    ? buildTextElement(random)
    : buildElement(random, random.pickFrom(types), Buffer.from(label));
};

const buildAnyElement = (random, depth) =>
{
  const buildSeries = (type, buildItem) =>
  {
    return buildElement(random, type, Buffer.concat(Array.from({ length: random.pickBelow(5) }, buildItem)));
  };
  const buildNumber = (type, numbers) => buildElement(random, type, Buffer.from(random.pickFrom(numbers)));
  const builders = [
    () => buildSeries(elementTypes.array, () => buildAnyElement(random, depth - 1)),
    () => buildSeries(elementTypes.object, () =>
    {
      return Buffer.concat([buildLabelElement(random), buildAnyElement(random, depth - 1)]);
    }),
    () => buildTextElement(random),
    () => Buffer.from([random.pickFrom([elementTypes.null, elementTypes.true, elementTypes.false])]),
    () => buildNumber(elementTypes.integer, ['0', '-1', '12', '9223372036854775807', '9223372036854775808']),
    () => buildNumber(elementTypes.integer5, ['0x1F', '-0Xff', '0x8000000000000000', '0xfffffffffffffffff']),
    () => buildNumber(elementTypes.real, ['1.5', '-0.0', '1e3', '9e999', '-9e999', '12.25E-2']),
    () => buildNumber(elementTypes.real5, ['.5', '-.5', '5.', '5.e3', '-5.']),
  ];

  return pickNested(random, builders, depth)();
};

// Well-formed JSONB, in every form SQLite reads.
export const buildJsonb = (random) =>
{
  return buildAnyElement(random, random.pickBelow(5));
};

export const pickJsonbWord = (random) =>
{
  return encodeBlob(buildJsonb(random));
};

// The JSONB with some bytes changed, cut out, or put in, or without its end.
export const damageJsonb = (random, jsonb) =>
{
  const place = random.pickBelow(jsonb.length);
  const splice = (start, end, bytes) =>
  {
    return Buffer.concat([jsonb.subarray(0, start), Buffer.from(bytes), jsonb.subarray(end)]);
  };
  const byte = jsonb[place];
  const changes = [
    () => splice(place, place + 1, [random.pickBelow(256)]),
    // Another type with the same size, and another size of the same type.
    () => splice(place, place + 1, [(byte & 0xf0) | random.pickBelow(16)]),
    () => splice(place, place + 1, [(byte & 0x0f) | (random.pickBelow(16) << 4)]),
    () => splice(place, place + 1, [byte + random.pickFrom([0x10, 0xf0, 1, 0xff])]),
    () => splice(place, jsonb.length, []),
    () => splice(place, place + 1, []),
    () => splice(place, place, [random.pickBelow(256)]),
  ];

  return random.pickFrom(changes)();
};
