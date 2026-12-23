import { buildCall, createFunctionCases, createLimitCases } from '../../functions.mjs';
import {
  buildEdgeValues, collations, damagedHexes, encodeText, pickOperand, pickRelative, takeBytesAs, toHex,
} from '../../values.mjs';

// Pieces of a text, among them such that a search, a cut, or a trim meets again.
const plainPieces = [
  ...['a', 'b', 'A', 'B', 'ab', 'aab', ' ', '\0', '0', '1f', 'C', '-', '\\', '\\\\', 'é', 'É', 'ß', '\u{7f}', '\u{80}'],
  ...['中', '\u{fffd}', '\u{ffff}', '\u{10000}', '\u{1f642}', '\u{10ffff}'],
];

const joinPieces = (random, encoding, pieces, mostPieces) =>
{
  const damaged = damagedHexes[encoding];
  const hexes = Array.from({ length: random.pickBelow(mostPieces + 1) }, () =>
  {
    return random.pickBelow(8) === 0 ? random.pickFrom(damaged) : toHex(encodeText(random.pickFrom(pieces), encoding));
  });

  return hexes.join('');
};

const pickPieces = (random, encoding, mostPieces) =>
{
  return `t:${joinPieces(random, encoding, plainPieces, mostPieces)}`;
};

const pickSmallInteger = (random) =>
{
  return `i:${random.pickBelow(25) - 12}`;
};

const hasBlob = (words) =>
{
  return words.some((word) => word.startsWith('b:'));
};

// sqlite3 copies as many bytes of a blob in UTF-16 to concat and concat_ws as it had before it became UTF-8, so it cuts
// it or reads past its end.
const isComparable = (encoding, { name, words }) =>
{
  return encoding === 'UTF-8' || !name.startsWith('concat') || !hasBlob(words);
};

const functionsOfOne = [
  ...['length', 'octet_length', 'trim', 'ltrim', 'rtrim', 'upper', 'lower', 'concat', 'char', 'unicode', 'unistr'],
  ...['hex', 'unhex', 'abs', 'sign', 'round', 'typeof', 'subtype'],
];

const functionsOfTwo = [
  ...['instr', 'trim', 'ltrim', 'rtrim', 'unhex', 'concat', 'concat_ws', 'round', 'substr', 'substring', 'min', 'max'],
  ...['nullif', 'like', 'glob', 'char'],
];

const functionsOfThree = ['substr', 'replace', 'concat', 'concat_ws', 'min', 'max', 'char', 'like'];

const pickCollation = (random, name) =>
{
  return ['min', 'max', 'nullif'].includes(name) ? random.pickFrom(collations) : 'binary';
};

const buildEdgeCalls = (random, encoding) =>
{
  const edges = buildEdgeValues(encoding);
  const ones = functionsOfOne.flatMap((name) => edges.map((word) => ({ name: name, words: [word] })));

  // Each edge at some place among otherCount other arguments.
  const buildCallsWithOthers = (names, otherCount) => names.flatMap((name) => edges.map((word) =>
  {
    const others = Array.from({ length: otherCount }, () =>
    {
      return random.pickBelow(2) === 0 ? random.pickFrom(edges) : pickRelative(random, word, encoding);
    });
    const place = random.pickBelow(otherCount + 1);

    return { name: name, words: others.toSpliced(place, 0, word), collation: pickCollation(random, name) };
  }));

  // The edges of an integer that zeroblob would make a blob of megabytes of.
  const lengths = ['null', 'i:-1', 'i:0', 'i:3', 'r:4014cccccccccccd', `i:${10n ** 9n + 1n}`, `i:${2n ** 63n - 1n}`];
  const blobs = [...lengths, `i:${-(2n ** 63n)}`, 'r:7ff0000000000000', encodeText('4x', encoding)].map((word) => ({
    name: 'zeroblob',
    words: [word],
  }));

  return [
    ...ones,
    ...buildCallsWithOthers(functionsOfTwo, 1),
    ...buildCallsWithOthers(functionsOfThree, 2),
    ...blobs,
  ];
};

const pickTextCall = (random, encoding) =>
{
  const pick = (mostPieces) => pickPieces(random, encoding, mostPieces);
  const pickBlobOrText = (mostPieces) =>
  {
    return random.pickBelow(4) === 0 ? takeBytesAs('b', pick(mostPieces)) : pick(mostPieces);
  };
  const calls = [
    () => [random.pickFrom(['length', 'unicode', 'upper', 'lower', 'hex', 'unistr', 'trim']), pickBlobOrText(8)],
    () => ['substr', pickBlobOrText(24), pickSmallInteger(random)],
    () => ['substr', pickBlobOrText(24), pickSmallInteger(random), pickSmallInteger(random)],
    () => ['instr', pickBlobOrText(12), pickBlobOrText(2)],
    () => ['replace', pickBlobOrText(12), pickBlobOrText(2), pickBlobOrText(3)],
    () => [random.pickFrom(['trim', 'ltrim', 'rtrim']), pickBlobOrText(8), pickBlobOrText(4)],
    () => [random.pickFrom(['concat', 'concat_ws']), pick(3), pick(3), random.pickFrom(['null', pick(3)]), pick(2)],
  ];
  const [name, ...words] = random.pickFrom(calls)();

  return { name: name, words: words };
};

const hexPieces = ['0', '9', 'a', 'F', 'fe', '00', ' ', '-', 'é', 'g', '\0'];
const escapePieces = [
  ...['\\', '\\\\', '\\0041', '\\00e9', '\\+01f642', '\\+110000', '\\ud83d', '\\uDE42', '\\U0001f642', '\\Uffffffff'],
  ...['\\0000', '\\u004', '\\+0000', '\\x', 'a', 'é', '\0'],
];

const pickCodedCall = (random, encoding) =>
{
  const pickFrom = (pieces, mostPieces) => encodeText(Array.from(
    { length: 1 + random.pickBelow(mostPieces) },
    () => random.pickFrom(pieces),
  ).join(''), encoding);
  const calls = [
    () => ['unhex', pickFrom(hexPieces, 6)],
    () => ['unhex', pickFrom(hexPieces, 6), pickFrom([' ', '-', 'é', 'g', '\0'], 3)],
    () => ['unistr', pickFrom(escapePieces, 3)],
    () => ['char', ...Array.from({ length: random.pickBelow(5) }, () => `i:${random.pickBelow(0x120000) - 100}`)],
  ];
  const [name, ...words] = random.pickFrom(calls)();

  return { name: name, words: words };
};

const pickNumberCall = (random, encoding) =>
{
  const operand = pickOperand(random, encoding);
  const relative = pickRelative(random, operand, encoding);
  const calls = [
    () => ['round', operand],
    () => ['round', operand, `i:${random.pickBelow(34) - 2}`],
    () => ['round', operand, `i:${random.pickBelow(17)}`],
    () => [random.pickFrom(['abs', 'sign', 'typeof', 'length', 'octet_length', 'hex']), operand],
    () => [random.pickFrom(['min', 'max', 'nullif']), operand, relative],
    () => [random.pickFrom(['min', 'max']), operand, pickOperand(random, encoding), relative],
  ];
  const [name, ...words] = random.pickFrom(calls)();

  return { name: name, words: words, collation: pickCollation(random, name) };
};

// The Kelvin sign, U+212A, is a k to Unicode, but not to SQLite.
const likePieces = [
  ...['%', '%', '_', '\\', '\\%', '\\_', '%_'],
  ...['a', 'A', 'b', 'ab', 'é', 'É', '\u{1f642}', '\u{212a}', 'k'],
];
const globPieces = [
  ...['*', '*', '?', '*?', '[', ']', '[a-b]', '[^a]', '[]a]', '[^]a]', '[a-]', '[-a]', '[a-b-c]', '[é-中]', '[b-a]'],
  ...['[^', 'a', 'b', 'A', 'ab', 'é', '-', '^', '\\'],
];
const subjectPieces = [
  ...['a', 'a', 'A', 'b', 'ab', 'é', 'É', '中', '-', ']', '^', '%', '_', '\\', 'k', '\u{212a}', '\u{1f642}'],
];

const pickPatternCall = (random, encoding) =>
{
  const isGlob = random.pickBelow(2) === 0;
  const pattern = `t:${joinPieces(random, encoding, isGlob ? globPieces : likePieces, 6)}`;
  const text = `t:${joinPieces(random, encoding, subjectPieces, 8)}`;
  const escapes = [
    ...['\\', '\\', '\\', '%', '_', 'a', 'A', 'é', '', 'ab', '\0', '\\\0a'].map((text) => encodeText(text, encoding)),
    ...['null', 'i:5', 'b:5c', `t:${damagedHexes[encoding][0]}`],
  ];
  const others = !isGlob && random.pickBelow(2) === 0 ? [random.pickFrom(escapes)] : [];

  return { name: isGlob ? 'glob' : 'like', words: [pattern, text, ...others] };
};

// Around the 50000 bytes of SQLITE_MAX_LIKE_PATTERN_LENGTH, which count in UTF-8 for a text and as they are for a blob.
const buildLongPatternCalls = (_, encoding) =>
{
  const patterns = [
    ...[50_000, 50_001].map((length) => encodeText('a'.repeat(length), encoding)),
    ...[25_000, 25_001].map((length) => encodeText('é'.repeat(length), encoding)),
    ...[50_000, 50_001].map((length) => `b:${'61'.repeat(length)}`),
  ];

  return ['like', 'glob'].flatMap((name) => [
    ...patterns.map((pattern) => ({ name: name, words: [pattern, pattern] })),
    // A pattern that is too long fails before the NULL counts.
    ...patterns.slice(0, 2).map((pattern) => ({ name: name, words: [pattern, 'null'] })),
  ]);
};

const pickCalls = (count, pick) =>
{
  return (random, encoding) => Array.from({ length: count }, () => pick(random, encoding));
};

const buildConnectionCalls = (_, encoding) =>
{
  const options = [
    ...['ENABLE_MATH_FUNCTIONS', 'sqlite_enable_math_functions', 'ENABLE_MATH', 'SQLITE_SQLITE_ENABLE_MATH_FUNCTIONS'],
    ...['', 'Enable_Percentile\0x', 'ENABLE_PERCENTILE=1', 'SQLITE_', 'NO_SUCH_OPTION'],
  ];

  return [
    ...['sqlite_version', 'sqlite_source_id', 'last_insert_rowid'].map((name) => ({ name: name, words: [] })),
    ...['null', 'i:0', ...options.map((option) => encodeText(option, encoding))].map((word) => ({
      name: 'sqlite_compileoption_used',
      words: [word],
    })),
    // The two libraries have other options, so only the numbers that none has.
    ...['i:-1', 'i:10000', `i:${2n ** 63n - 1n}`].map((word) => ({ name: 'sqlite_compileoption_get', words: [word] })),
  ];
};

const createTopic = (name, buildCalls) =>
{
  return {
    name: `core functions, ${name}`,
    buildQuestions: (random, encoding) =>
    {
      return buildCalls(random, encoding).filter((call) => isComparable(encoding, call)).map(buildCall);
    },
  };
};

const buildLimitedCalls = (_, encoding) =>
{
  // The lengths in characters at which a result, with or without a NUL behind it, passes the limit in some encoding.
  const lengths = [83, 84, 124, 125, 166, 167, 249, 250, 332, 333, 334, 499, 500, 501, 998, 999, 1000];
  const repeat = (character, length) => encodeText(character.repeat(length), encoding);
  const calls = lengths.flatMap((length) => [
    ...['a', 'é', '中'].flatMap((character) => [
      ...['upper', 'lower', 'hex', 'trim', 'unistr', 'concat'].map((name) => [name, repeat(character, length)]),
      ['substr', repeat(character, length), 'i:1'],
      ['trim', encodeText('b', encoding), repeat(character, length)],
      ['replace', repeat(character, length), encodeText('b', encoding), encodeText('', encoding)],
      ['replace', repeat(character, length), encodeText('', encoding), encodeText('b', encoding)],
      ['replace', repeat(character, length), encodeText(character, encoding), encodeText('aa', encoding)],
      ['replace', repeat(character, length), encodeText(character, encoding), encodeText('a', encoding)],
      ['concat', repeat(character, length), encodeText('a', encoding)],
      ['concat_ws', encodeText(character, encoding), repeat(character, length), encodeText('a', encoding)],
    ]),
    ['hex', `b:${'00'.repeat(length)}`],
    ['zeroblob', `i:${length}`],
    ['randomblob', `i:${length}`],
  ]);
  const beyond = ['zeroblob', 'randomblob'].flatMap((name) =>
    ['i:1001', 'i:-5', `i:${2n ** 63n - 1n}`, `i:${9n * 10n ** 18n}`].map((word) => [name, word]),
  );

  return [...calls, ...beyond].map(([name, ...words]) => ({ name: name, words: words }));
};

export const scalarCases = [
  ...createFunctionCases(100, [
    createTopic('edge values', buildEdgeCalls),
    createTopic('texts', pickCalls(12000, pickTextCall)),
    createTopic('codes of characters and bytes', pickCalls(6000, pickCodedCall)),
    createTopic('numbers', pickCalls(10000, pickNumberCall)),
    createTopic('patterns', pickCalls(20000, pickPatternCall)),
    createTopic('the connection', buildConnectionCalls),
    createTopic('the limit on a pattern', buildLongPatternCalls),
  ]),
  ...createLimitCases(130, [
    { name: 'core functions, the limit on the length', limits: [1000], buildCalls: buildLimitedCalls },
  ]),
];
