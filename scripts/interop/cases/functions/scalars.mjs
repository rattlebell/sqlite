import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { buildCall, DEFAULT_LENGTH_LIMIT, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
import { buildEdgeValues, collations, encodeText, pickOperand, pickRelative, toSqlLiteral } from '../../values.mjs';

// Pieces of a text, among them such that a search, a cut, or a trim meets again.
const plainPieces = [
  ...['a', 'b', 'A', 'B', 'ab', 'aab', ' ', '\0', '0', '1f', 'C', '-', '\\', '\\\\', 'é', 'É', 'ß', '\u{7f}', '\u{80}'],
  ...['中', '\u{fffd}', '\u{ffff}', '\u{10000}', '\u{1f642}', '\u{10ffff}'],
];

// Bytes that are no whole character: a tail alone, a lead alone, a form that is too long, and halves of a pair.
const damagedPieces = {
  'UTF-8': ['80', 'bf80', 'c3', 'e4b8', 'ff', 'c080', 'c1bf', 'eda080', 'edb080', 'f7bfbfbf', 'f8888080', 'fd808080'],
  'UTF-16le': ['00d8', '00dc', 'ffdb', '42de3dd8'],
  'UTF-16be': ['d800', 'dc00', 'dbff', 'de42d83d'],
};

const toHex = (word) =>
{
  return word.slice(word.indexOf(':') + 1);
};

const joinPieces = (random, encoding, pieces, mostPieces) =>
{
  const damaged = damagedPieces[encoding];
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
  ...['hex', 'unhex','abs', 'sign', 'round', 'typeof', 'subtype'],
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
  const several = [...functionsOfTwo, ...functionsOfThree].flatMap((name, i) =>
    edges.flatMap((word) =>
    {
      const others = Array.from({ length: i < functionsOfTwo.length ? 1 : 2 }, () =>
      {
        return random.pickBelow(2) === 0 ? random.pickFrom(edges) : pickRelative(random, word, encoding);
      });
      const place = random.pickBelow(others.length + 1);

      return [{ name: name, words: others.toSpliced(place, 0, word), collation: pickCollation(random, name) }];
    }),
  );

  // The edges of an integer that zeroblob would make a blob of megabytes of.
  const lengths = ['null', 'i:-1', 'i:0', 'i:3', 'r:4014cccccccccccd', `i:${10n ** 9n + 1n}`, `i:${2n ** 63n - 1n}`];
  const blobs = [...lengths, `i:${-(2n ** 63n)}`, 'r:7ff0000000000000', encodeText('4x', encoding)].map((word) => ({
    name: 'zeroblob',
    words: [word],
  }));

  return [...ones, ...several, ...blobs];
};

const pickTextCall = (random, encoding) =>
{
  const pick = (mostPieces) => pickPieces(random, encoding, mostPieces);
  const pickBlobOrText = (mostPieces) =>
  {
    return random.pickBelow(4) === 0 ? `b:${toHex(pick(mostPieces))}` : pick(mostPieces);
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
    ...['null', 'i:5', 'b:5c', `t:${damagedPieces[encoding][0]}`],
  ];
  const others = !isGlob && random.pickBelow(2) === 0 ? [random.pickFrom(escapes)] : [];

  return { name: isGlob ? 'glob' : 'like', words: [pattern, text, ...others] };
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

// Each topic with the calls it asks, for which it gets random numbers of its own.
const topics = {
  'edge values': buildEdgeCalls,
  texts: pickCalls(12000, pickTextCall),
  'codes of characters and bytes': pickCalls(6000, pickCodedCall),
  numbers: pickCalls(10000, pickNumberCall),
  patterns: pickCalls(20000, pickPatternCall),
  'the connection': buildConnectionCalls,
};

const createCase = (topic, buildCalls, encoding, seed) =>
{
  return {
    name: `functions: core functions, ${topic}, ${encoding}`,
    run: async (bench) =>
    {
      bench.steps.push(`seed ${seed}`);
      const programs = await openFunctions(bench, { encoding: encoding });
      const calls = buildCalls(createRandom(seed), encoding).filter((call) => isComparable(encoding, call));
      expectNoDifferences(await findAnswerDifferences(programs, calls.map(buildCall)));
    },
  };
};

// What the limit on the length refuses. The words of sqlite3 would be over the limit too, so the lengths are compared.
const LOW_LIMIT = 1000;

// The calls take their arguments from a table that is filled before the limit is there, since it binds a statement too.
const fillArguments = async (sqlite, calls) =>
{
  const rows = calls.map(({ words }, i) =>
  {
    return `(${[i + 1, ...Array.from({ length: 3 }, (_, j) => toSqlLiteral(words[j] ?? 'null'))].join(', ')})`;
  });
  await expectAnswer(sqlite, `.limit length ${DEFAULT_LENGTH_LIMIT}`, '');
  await expectAnswer(sqlite, 'CREATE TABLE arguments(id INTEGER PRIMARY KEY, a1, a2, a3);', '');
  await expectAnswer(sqlite, `INSERT INTO arguments VALUES ${rows.join(', ')};`, '');
  await expectAnswer(sqlite, `.limit length ${LOW_LIMIT}`, '');
};

const buildLengthQuestion = (call, i) =>
{
  const { expression, command } = buildCall(call);
  const callSql = `${call.name}(${call.words.map((_, j) => `a${j + 1}`).join(', ')})`;
  const sql = `SELECT typeof(${callSql}) || ' ' || octet_length(${callSql}) FROM arguments WHERE id = ${i + 1};`;

  return { expression: expression, sql: sql, command: command };
};

const isSameLength = (expected, actual) =>
{
  if (!actual.startsWith('ok '))
  {
    return expected === actual;
  }

  const type = actual.startsWith('ok t:') ? 'text' : 'blob';

  return expected === `ok ${type} ${toHex(actual).length / 2}`;
};

const buildLimitCalls = (encoding) =>
{
  // The lengths in characters at which a result, with or without a NUL behind it, passes the limit in some encoding.
  const lengths = [83, 84, 124, 125, 166, 167, 249, 250, 332, 333, 334, 499, 500, 501, 998, 999, 1000];
  const repeat = (character, length) => encodeText(character.repeat(length), encoding);
  const isWithinLimit = (word) => toHex(word).length / 2 <= LOW_LIMIT;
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

  return [...calls, ...beyond]
    .map(([name, ...words]) => ({ name: name, words: words }))
    .filter(({ words }) => words.every((word) => !/^[tb]:/u.test(word) || isWithinLimit(word)));
};

const createLimitCase = (encoding) =>
{
  return {
    name: `functions: core functions, the limit on the length, ${encoding}`,
    run: async (bench) =>
    {
      const programs = await openFunctions(bench, { encoding: encoding, lengthLimit: LOW_LIMIT });
      const calls = buildLimitCalls(encoding);
      await fillArguments(programs.sqlite, calls);
      const questions = calls.map(buildLengthQuestion);
      expectNoDifferences(await findAnswerDifferences(programs, questions, isSameLength));
    },
  };
};

export const scalarCases = encodings.flatMap((encoding, i) => [
  ...Object.entries(topics).map(([topic, buildCalls], j) => createCase(topic, buildCalls, encoding, 100 + 10 * i + j)),
  createLimitCase(encoding),
]);
