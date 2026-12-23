// A value of a row is a word, as tests/src/interop/trees.rt has it: null, i:<decimal>, r:<8 bytes in hex>,
// t:<the bytes as stored in hex>, or b:<hex>.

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

// Both sides of each width a record has for an integer: 1, 2, 3, 4, 6, and 8 bytes, and none for 0 and 1.
const integerWords = [
  ...[7n, 15n, 23n, 31n, 47n].flatMap((bits) => [-(2n ** bits) - 1n, -(2n ** bits), 2n ** bits - 1n, 2n ** bits]),
  ...[-(2n ** 63n), 2n ** 63n - 1n, -1n, 0n, 1n, 2n, 5n],
].map((number) => `i:${number}`);

const realWords = [0, -0, 0.5, 1, 5, -1.5, Math.PI, 1e300, -1e300, 5e-324, Infinity, -Infinity].map((number) =>
{
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleBE(number);

  return `r:${bytes.toString('hex')}`;
});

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
