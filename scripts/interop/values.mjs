// A value is a word, as tests/src/interop/words.rt has it: null, i:<decimal>, r:<8 bytes in hex>,
// t:<the bytes as stored in hex>, or b:<hex>. The order of a key names each column, as in binary:asc,nocase:desc.

export const encodeText = (text, encoding) =>
{
  const bytes = Buffer.from(text, encoding === 'UTF-8' ? 'utf8' : 'utf16le');

  return `t:${(encoding === 'UTF-16be' ? bytes.swap16() : bytes).toString('hex')}`;
};

export const decodeText = (word, encoding) =>
{
  const bytes = Buffer.from(word.slice('t:'.length), 'hex');

  return (encoding === 'UTF-16be' ? bytes.swap16() : bytes).toString(encoding === 'UTF-8' ? 'utf8' : 'utf16le');
};

export const encodeReal = (number) =>
{
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleBE(number);

  return `r:${bytes.toString('hex')}`;
};

const decodeReal = (word) =>
{
  return Buffer.from(word.slice('r:'.length), 'hex').readDoubleBE();
};

export const collations = ['binary', 'nocase', 'rtrim'];

// The terms of an ORDER BY that sorts columns as the key order does.
export const toOrderSql = (order, columns) =>
{
  return order
    .split(',')
    .map((name, i) => `${columns[i]} COLLATE ${name.replace(':', ' ')}`)
    .join(', ');
};

export const toSqlLiteral = (word) =>
{
  const [type, content] = word.split(':');
  const literals = {
    null: () => 'NULL',
    i: () => content,
    r: () => `ieee754_from_blob(x'${content}')`,
    t: () => `CAST(x'${content}' AS TEXT)`,
    b: () => `x'${content}'`,
  };

  return literals[type]();
};

// The SQL that gives the word of the value in column.
export const toWordSql = (column) =>
{
  return [
    `CASE typeof(${column}) WHEN 'null' THEN 'null' WHEN 'integer' THEN 'i:' || ${column}`,
    `WHEN 'real' THEN 'r:' || lower(hex(ieee754_to_blob(${column})))`,
    `WHEN 'text' THEN 't:' || lower(hex(CAST(${column} AS BLOB)))`,
    `ELSE 'b:' || lower(hex(${column})) END`,
  ].join(' ');
};

// The SQL that gives the words of a row, as the test program writes a record.
export const toWordsSql = (columns) =>
{
  return columns.map(toWordSql).join(" || ',' || ");
};

// Both sides of each width a record has for an integer: 1, 2, 3, 4, 6, and 8 bytes, and none for 0 and 1.
const integerWords = [
  ...[7n, 15n, 23n, 31n, 47n].flatMap((bits) => [-(2n ** bits) - 1n, -(2n ** bits), 2n ** bits - 1n, 2n ** bits]),
  ...[-(2n ** 63n), 2n ** 63n - 1n, -1n, 0n, 1n, 2n, 5n],
].map((number) => `i:${number}`);

const realWords = [0, -0, 0.5, 1, 5, -1.5, Math.PI, 1e300, -1e300, 5e-324, Infinity, -Infinity].map(encodeReal);

// Texts that the collations take as equal or put in another order than their bytes, also across the encodings.
const texts = [
  ...['', ' ', 'a', 'A', 'a ', 'a  ', 'A ', 'a\t', 'ab', 'aB', 'Ab', 'a\0b', 'a\0C', '_', 'é', 'É'],
  // The first sorts before the second as UTF-8, and behind it as UTF-16.
  ...[String.fromCodePoint(0xffee), String.fromCodePoint(0x1f642)],
];

const pickLongLength = (random, pageSize) =>
{
  return random.pickFrom([
    // Around the most of a key, and of a row, that stays on the page.
    Math.floor(pageSize / 4) - 60 + random.pickBelow(80),
    pageSize - 60 + random.pickBelow(80),
    2 * pageSize + random.pickBelow(pageSize),
  ]);
};

export const pickText = (random, encoding, length) =>
{
  return encodeText(
    Array.from({ length: length }, () => random.pickFrom('abcABC é')).join(''),
    encoding,
  );
};

const pickBlob = (random, length) =>
{
  // One byte repeated: SQL and answers of megabytes are slow to compare otherwise.
  return `b:${random.pickBelow(256).toString(16).padStart(2, '0').repeat(length)}`;
};

export const pickValue = (random, layout) =>
{
  const pickWords = [
    () => 'null',
    () => random.pickFrom(integerWords),
    () => random.pickFrom(realWords),
    () => encodeText(random.pickFrom(texts), layout.encoding),
    () => pickText(random, layout.encoding, random.pickBelow(30)),
    () => pickBlob(random, random.pickBelow(30)),
  ];

  if (random.pickBelow(40) === 0)
  {
    const length = pickLongLength(random, layout.pageSize);
    const isBlob = random.pickBelow(2) === 0;

    return isBlob ? pickBlob(random, length) : pickText(random, layout.encoding, length);
  }

  return random.pickFrom(pickWords)();
};

const takeBytesAs = (type, word) =>
{
  return `${type}:${word.slice(word.indexOf(':') + 1)}`;
};

// Where a number changes its type or its text: the ends of i64, 2^51, up to which a real counts as the integer of its
// text, 2^53, up to which each integer is a real, and the counts at which a shift has moved every bit out.
const edgeIntegerWords = [
  ...[1n, 5n, 10n, 63n, 64n, 65n, 2n ** 32n, 10n ** 15n, 10n ** 17n],
  ...[2n ** 51n, 2n ** 53n, 2n ** 62n].flatMap((number) => [number - 1n, number, number + 1n]),
  ...[2n ** 63n - 1024n, 2n ** 63n - 513n, 2n ** 63n - 2n, 2n ** 63n - 1n],
]
  .flatMap((number) => [`i:${number}`, `i:${-number}`])
  .concat('i:0', `i:${-(2n ** 63n)}`);

const edgeRealWords = [
  ...[0, 0.1, 0.1 + 0.2, 1 / 3, 0.5, 1, 1.5, 5, 9.5, 49.47, Math.PI, 0.0001, 0.00001, 1.5e-5, 0.9999999999999999],
  ...[123456.789012345, 1234567.89012345678, 0.12345678901234568, 99999999999999.98, 123456789012345680],
  ...[1e15, 1e16, 99999999999999980, 1e17, 1e22, 1e23, 1e100, 1e300],
  ...[2 ** 47, 2 ** 51 - 1, 2 ** 51, 2 ** 53 - 1, 2 ** 53, 2 ** 53 + 2],
  // The last real below 2^63, 2^63, and the first one above it.
  ...[2 ** 63 - 1024, 2 ** 63, 2 ** 63 + 2048, 2 ** 64],
  // The smallest and the largest subnormal real, the smallest normal one, and the largest of all.
  ...[5e-324, 2.225073858507201e-308, 2.2250738585072014e-308, Number.MAX_VALUE, Infinity],
].flatMap((number) => [encodeReal(number), encodeReal(-number)]);

const edgeNumericTexts = [
  ...['0', '-0', '-0.0', '+5', '-5', ' 5 ', '\t\n\v\f\r5', '5 x', '5.0', '.5', '5.', '.', '-.', '+', '-', '--5', '- 5'],
  ...['007', '12abc', '1.5abc', '5.x', '1e5', '1E+5', '1e-5', '1e', '1e+', '1.e', '1e5x', '1e400', '-1e400', '1e-400'],
  ...['1e99999999999999999999', '0e999', '0x10', '0x', 'Inf', '-Inf', 'inf', 'Inf ', ' inf', 'Infinity', 'nan', 'NaN'],
  ...['9223372036854775807', '9223372036854775808', '-9223372036854775808', '-9223372036854775809'],
  ...['9223372036854775807x', '9223372036854775808x', '-9223372036854775808x', '-9223372036854775808.0'],
  ...['2251799813685247', '2251799813685248', '2251799813685248.0', '9007199254740992', '9007199254740993'],
  ...['9007199254740993.0', '9007199254740993x', '18446744073709551615', '18446744073709551616'],
  ...['1844674407370955159', '1844674407370955160', '12345678901234567890', '0.12345678901234567890'],
  ...['0.1', '1.00000000000000000001', '3500000000000000.2500001', '00000000000000000000001'],
  ...['4.9e-324', '2.4703282292062327e-324', '2.4703282292062328e-324', '2.2250738585072011e-308'],
  ...['1.7976931348623157e308', '1.7976931348623159e308', '99999999999999999999999'],
  ...['5\0', '5\x006', '\x005', '9007199254740993\0', '5.0\0', 'Inf\0', 'abc'],
];

// Characters above U+00FF: the low byte of the first is that of the digit 0.
const wideTexts = [0x130, 0x3130, 0xff11, 0x1f642]
  .map((codePoint) => String.fromCodePoint(codePoint))
  .flatMap((character) => [character, `5${character}`, `${character}5`, `5.5 ${character}`]);

// Bytes that are no whole text in one of the encodings, where a surrogate stands alone or a character is cut.
const damagedTextWords = ['ffff', 'eda0', 'c331', '00d8', 'd800', '3dd83100', 'd83d0031'].map((hex) => `t:${hex}`);

const edgeBlobWords = ['', '31', '3100', '0031', '310035', '312e35', 'fffe3100', 'feff0031', 'c3', '00'].map(
  (hex) => `b:${hex}`,
);

// The values at which a conversion, an operator, or a comparison takes another turn.
export const buildEdgeValues = (encoding) =>
{
  const textWords = [...texts, ...edgeNumericTexts, ...wideTexts].map((text) => encodeText(text, encoding));

  return [
    ...['null', ...edgeIntegerWords, ...edgeRealWords, ...textWords, ...damagedTextWords, ...edgeBlobWords],
    ...textWords.map((word) => takeBytesAs('b', word)),
  ];
};

const pickBits = (random) =>
{
  return (BigInt(random.pickBelow(2 ** 32)) << 32n) | BigInt(random.pickBelow(2 ** 32));
};

// Of every width alike, as the width decides where a sum or a product overflows.
const pickInteger = (random) =>
{
  return BigInt.asIntN(64, pickBits(random)) >> BigInt(random.pickBelow(64));
};

const pickDigits = (random, mostDigits) =>
{
  const digits = Array.from({ length: random.pickBelow(mostDigits + 1) }, () => random.pickBelow(10)).join('');

  // A run of 0 or 9 at the end is where the text of a real rounds to fewer digits.
  return digits + random.pickFrom(['', '', '', '0', '9']).repeat(random.pickBelow(8));
};

const pickReal = (random) =>
{
  const pickNumbers = [
    () => Buffer.from(pickBits(random).toString(16).padStart(16, '0'), 'hex').readDoubleBE(),
    () => Number(`${pickDigits(random, 20)}1e${random.pickBelow(60) - 40}`),
    () => Number(`${1 + random.pickBelow(9)}.${pickDigits(random, 16)}`),
    () => Number(pickInteger(random)),
  ];
  const number = random.pickFrom(pickNumbers)();

  // The word of a NaN would be NULL to SQL.
  return Number.isNaN(number) ? 0.1 : number * random.pickFrom([1, -1]);
};

const pickNumericText = (random) =>
{
  const fraction = random.pickFrom(['', '', '.', `.${pickDigits(random, 20)}`]);
  const exponent = random.pickFrom(['', '', `e${random.pickBelow(40) - 20}`, `E${random.pickBelow(700) - 350}`]);
  const parts = [
    random.pickFrom(['', '', '', ' ', '\t ', '\n']),
    random.pickFrom(['', '', '', '-', '+']),
    pickDigits(random, 20),
    fraction,
    exponent,
    random.pickFrom(['', '', '', '', ' ', 'x', '\0', ' 5', ...wideTexts]),
  ];

  return parts.join('');
};

const pickBytes = (random, mostBytes) =>
{
  const bytes = Array.from({ length: random.pickBelow(mostBytes + 1) }, () => random.pickBelow(256));

  return Buffer.from(bytes).toString('hex');
};

export const pickOperand = (random, encoding) =>
{
  const pickWords = [
    () => `i:${pickInteger(random)}`,
    () => encodeReal(pickReal(random)),
    () => encodeText(pickNumericText(random), encoding),
    () => encodeText(pickNumericText(random), encoding),
    () => takeBytesAs('b', encodeText(pickNumericText(random), encoding)),
    () => `b:${pickBytes(random, 9)}`,
  ];

  return random.pickFrom(pickWords)();
};

// A value that is equal to that of word under some affinity or collation, or almost so.
export const pickRelative = (random, word, encoding) =>
{
  const pickNumberRelative = (number, neighbour) =>
  {
    const text = `${number}`.replace('Infinity', 'Inf');
    const relatives = [
      () => encodeReal(Number(number)),
      () => (Number.isFinite(Number(number)) ? `i:${BigInt.asIntN(64, BigInt(Math.trunc(Number(number))))}` : word),
      () => neighbour,
      () => encodeText(text, encoding),
      () => encodeText(text + random.pickFrom([' ', '.0', 'e0', 'x', '\0']), encoding),
      () => takeBytesAs('b', encodeText(text, encoding)),
    ];

    return random.pickFrom(relatives)();
  };

  const pickTextRelative = (content) =>
  {
    // A blob may end with half a character of UTF-16.
    const wholeLength = encoding === 'UTF-8' ? content.length : content.length - (content.length % 4);
    const text = decodeText(`t:${content.slice(0, wholeLength)}`, encoding);
    const relatives = [
      () => encodeText(text.toUpperCase(), encoding),
      () => encodeText(text.toLowerCase(), encoding),
      () => encodeText(text + random.pickFrom([' ', '  ', '\t', '\0', 'a']), encoding),
      () => encodeText(text.trimEnd(), encoding),
      () => takeBytesAs(word.startsWith('b') ? 't' : 'b', encodeText(text, encoding)),
      () => encodeReal(Number.parseFloat(text) || 0),
      () => word,
    ];

    return random.pickFrom(relatives)();
  };

  const [type, content] = word.split(':');
  const picks = {
    null: () => 'null',
    i: () => pickNumberRelative(BigInt(content), `i:${BigInt.asIntN(64, BigInt(content) + 1n)}`),
    r: () =>
    {
      const nextBits = (BigInt(`0x${content}`) + 1n).toString(16).padStart(16, '0');
      // The bits behind those of an infinity are a NaN.
      const neighbour = Math.abs(decodeReal(word)) === Infinity ? word : `r:${nextBits}`;

      return pickNumberRelative(decodeReal(word), neighbour);
    },
    t: () => pickTextRelative(content),
    b: () => pickTextRelative(content),
  };

  return picks[type]();
};
