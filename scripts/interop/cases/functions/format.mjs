import { expectNoDifferences } from '../../differences.mjs';
import {
  buildCall, createFunctionCases, createLimitCases, DEFAULT_LENGTH_LIMIT, findLimitedDifferences, isSameLength,
} from '../../functions.mjs';
import { buildEdgeValues, damagedHexes, encodeReal, encodeText, pickOperand, toWordSql } from '../../values.mjs';

const DIRECTIVE_ROUNDS = 3;
const RANDOM_CALLS = 30_000;
const CALLS_PER_LIMIT = 1_500;
const CALLS_IN_A_STATEMENT = 20;

const integerLetters = [...'diuroxXp'];
const realLetters = [...'feEgG'];
const textLetters = [...'szcqQwjJ'];
const flags = [...'-+ #!0,'];

// Each flag alone, each pair in both orders, and none.
const flagSets = ['', ...flags, ...flags.flatMap((first) => flags.map((second) => first + second))];

const widths = ['', '1', '5', '20', '40'];
const precisions = ['', '.', '.0', '.1', '.5', '.20', '.40'];

const realWords = [
  ...[0, -0, 1, -1, 0.5, -0.5, 1.5, 2.5, 0.05, -0.04, 9.995, 999999.5, 0.0001, 0.00001234, 49.47, 1 / 3, Math.PI],
  ...[123456, 1234567.891, -12345678.9, 1e15, 1e16, 123456789012345680, 1e23, 1e100, 5e-324, 2.2250738585072014e-308],
  ...[Number.MAX_VALUE, Infinity, -Infinity],
].map(encodeReal);

const integerWords = [
  ...[0n, 1n, 2n, 3n, 4n, 11n, 12n, 13n, 21n, 101n, 112n, 999n, 1000n, 123456n, 1234567n],
  ...[2n ** 31n, 2n ** 32n, 2n ** 63n - 1n],
]
  .flatMap((number) => [`i:${number}`, `i:${-number}`])
  .concat(`i:${-(2n ** 63n)}`);

const texts = [
  ...['', 'a', "it's", '"quoted"', "''", 'back\\slash', 'line\nbreak', '\t\b\f\r\u0001\u001f\u007f', "'\n\\\"", 'a\0b'],
  ...['é', 'éa', 'aéb', '€uro', "ééé'ééé"],
  ...[String.fromCodePoint(0x1f642), `x${String.fromCodePoint(0x1f642)}y`],
  ...['a text of more than seventy bytes, which has a buffer of its own: 0123456789 0123456789'],
];

const buildTextWords = (encoding) =>
{
  return [
    ...['null', 'b:', 'b:0061', 'b:27c327', 'i:-12', 'r:3ff8000000000000'],
    ...texts.map((text) => encodeText(text, encoding)),
    ...damagedHexes['UTF-8'].flatMap((hex) => [`t:${hex}`, `b:${hex}`]),
  ];
};

// Every flag set, width, precision, and letter, each with a few of the words, in formats of several directives.
const buildDirectiveQuestions = (random, encoding) =>
{
  const textWords = buildTextWords(encoding);
  const edges = buildEdgeValues(encoding);
  const groups = [
    { letters: integerLetters, words: integerWords },
    { letters: realLetters, words: realWords },
    { letters: textLetters, words: textWords },
  ];
  const rounds = Array.from({ length: DIRECTIVE_ROUNDS }, () => groups).flat();
  const calls = rounds.flatMap(({ letters, words }) =>
  {
    return letters.flatMap((letter) =>
    {
      const directives = flagSets.flatMap((flagSet) =>
      {
        return widths.flatMap((width) => precisions.map((precision) => `%${flagSet}${width}${precision}${letter}`));
      });
      const pickWords = () => random.pickFrom([words, words, words, edges, [pickOperand(random, encoding)]]);

      return directives.map((directive) => ({ directive: directive, word: random.pickFrom(pickWords()) }));
    });
  });

  return Array.from({ length: Math.ceil(calls.length / CALLS_IN_A_STATEMENT) }, (_, i) =>
  {
    const part = calls.slice(i * CALLS_IN_A_STATEMENT, (i + 1) * CALLS_IN_A_STATEMENT);
    const format = part.map(({ directive }) => `${directive}|`).join('');

    return buildCall({ name: 'format', words: [encodeText(format, encoding), ...part.map(({ word }) => word)] });
  });
};

const pickAmount = (random) =>
{
  return random.pickFrom(['', '', '', '0', '1', '2', '5', '17', '20', '36', '37', '40', '69', '4294967298', '*', '*']);
};

const pickDirective = (random) =>
{
  const flagSet = Array.from({ length: random.pickBelow(4) }, () => random.pickFrom(flags)).join('');
  const precision = random.pickFrom(['', `.${pickAmount(random)}`]);
  const size = random.pickFrom(['', '', '', '', 'l', 'll']);
  const letter = random.pickFrom([...integerLetters, ...realLetters, ...textLetters, '%', 'n']);

  return `%${flagSet}${pickAmount(random)}${precision}${size}${letter}`;
};

const brokenPieces = [
  ...['%', '%%', '%5', '%-', '%.', '%.5', '%*', '%.*', '%l', '%ll', '%lll', '%llld'],
  ...['%y', '%S', '%T', '%k', '%5-d', '%é'],
  ...['%.-5d', '%.5.5d', '%**d', '%*5d', '%-05.3', '%5\0d', 'a\0b', '% ', '%A', '%D', '%.l', '%5l'],
];

const pickFormat = (random) =>
{
  const pickPieces = [
    () => pickDirective(random),
    () => pickDirective(random),
    () => pickDirective(random),
    () => random.pickFrom(['', 'a', ' text ', '100', 'é', "'", '|']),
  ];
  const pieces = Array.from({ length: 1 + random.pickBelow(6) }, () => random.pickFrom(pickPieces)());

  // One that breaks the format ends most of them, so few have one.
  return random.pickBelow(6) === 0 ? [...pieces, random.pickFrom(brokenPieces), 'z%d'].join('') : pieces.join('');
};

const buildWordPick = (random, encoding) =>
{
  const lists = [integerWords, realWords, buildTextWords(encoding), buildEdgeValues(encoding)];
  // Small numbers, which serve as widths and precisions, also below zero and past 32 bits.
  const amounts = [-40, -5, -1, 0, 1, 3, 12, 30, 2 ** 32 + 7, -(2 ** 31)].map((amount) => `i:${amount}`);

  return () =>
  {
    const list = random.pickFrom([amounts, amounts, ...lists, null]);

    return list === null ? pickOperand(random, encoding) : random.pickFrom(list);
  };
};

// A width that a word of any number may set would make a text of up to a gigabyte.
const RANDOM_LENGTH_LIMIT = 20_000;

// From this length on sqlite3 answers with the length alone, since the hexadecimal digits of a text would be over the
// limit.
const FIRST_LONG_LENGTH = 5_000;

const edgeCalls = [
  { name: 'format', words: [] },
  { name: 'format', words: ['null'] },
  { name: 'format', words: ['null', 'i:1'] },
  { name: 'printf', words: ['i:12'] },
  { name: 'printf', words: ['b:256425640064', 'i:1'] },
];

const buildRandomQuestions = (random, encoding) =>
{
  const pickWord = buildWordPick(random, encoding);
  const isShortSql = `octet_length(v) < ${FIRST_LONG_LENGTH}`;
  const answerSql = `CASE WHEN ${isShortSql} THEN ${toWordSql('v')} ELSE octet_length(v) END`;
  const picked = Array.from({ length: RANDOM_CALLS }, () =>
  {
    const words = Array.from({ length: random.pickBelow(8) }, pickWord);
    const name = random.pickFrom(['format', 'printf']);
    const formatWord = encodeText(pickFormat(random), encoding);

    return buildCall({ name: name, words: [formatWord, ...words], answerSql: answerSql });
  });

  return [...edgeCalls.map(buildCall), ...picked];
};

const buildQuoteQuestions = (random, encoding) =>
{
  const words = [
    ...buildEdgeValues(encoding),
    ...buildTextWords(encoding),
    ...realWords,
    ...Array.from({ length: 3000 }, () => pickOperand(random, encoding)),
  ];

  return words.flatMap((word) => ['quote', 'unistr_quote'].map((name) => buildCall({ name: name, words: [word] })));
};

const isSameWordOrLength = (expected, actual) =>
{
  return /^ok \d+$/u.test(expected) ? isSameLength(expected, actual) : expected === actual;
};

const pickLimitedFormat = (random, limit) =>
{
  const pickNear = () => Math.max(0, limit + 6 - random.pickBelow(random.pickFrom([14, 60])));
  const pickPart = () => 1 + random.pickBelow(limit);
  const flagSet = random.pickFrom(['', '', '-', '0', '!', '#', ',', '0,']);
  const pickDirectives = [
    () => `%${flagSet}${pickNear()}${random.pickFrom([...integerLetters, ...realLetters, ...textLetters, '%'])}`,
    () => `%${flagSet}.${pickNear()}${random.pickFrom([...integerLetters, ...realLetters, 'c'])}`,
    () => `%${flagSet}${pickPart()}.${pickPart()}${random.pickFrom([...integerLetters, ...realLetters, 'c'])}`,
    () => 'x'.repeat(pickNear()),
    () =>
    {
      const first = pickPart();
      const rest = Math.max(1, pickNear() - first);
      const between = random.pickFrom(['', 'x', '%n', '%d']);

      return `%${first}d${between}%${flagSet}${rest}${random.pickFrom([...'dfgescqQJj'])}`;
    },
    () => random.pickFrom(['%s', '%q', '%Q', '%w', '%j', '%J', '%#q', '%#Q', '%!s', '%s%s', '%5s%J']),
  ];

  return random.pickFrom(pickDirectives)();
};

const buildLimitedCalls = (random, encoding, limit) =>
{
  return Array.from({ length: CALLS_PER_LIMIT }, () =>
  {
    // In UTF-16 a text of half the limit has all of it, and a quote or a control character makes the answer longer.
    const mostCharacters = Math.floor(limit / (encoding === 'UTF-8' ? 1 : 2));
    const length = Math.max(0, mostCharacters - random.pickBelow(random.pickFrom([10, mostCharacters])));
    const base = random.pickFrom(['a', "a'", 'a\\', 'a\n', 'aaaaaaaaa\u0001', '"abc']).repeat(length).slice(0, length);
    const word = random.pickFrom([
      encodeText(base, encoding),
      encodeText(base, encoding),
      `b:${'ab'.repeat(Math.floor((limit * (2 + random.pickBelow(3))) / 8))}`,
      ...[random.pickFrom(integerWords), random.pickFrom(realWords)],
    ]);
    const name = random.pickFrom(['quote', 'unistr_quote', 'format', 'format', 'format', 'format']);

    return name === 'format'
      ? { name: name, words: [encodeText(pickLimitedFormat(random, limit), encoding), word, word] }
      : { name: name, words: [word] };
  });
};

const findHugeDifferences = async (bench) =>
{
  const amounts = ['2147483647', '1000000001', '2147483648000'];
  const directives = [...integerLetters, ...realLetters, ...textLetters, '%'].flatMap((letter) => [
    ...amounts.slice(0, 2).map((amount) => `%${amount}${letter}`),
    `%0${amounts[0]}${letter}`,
  ]);
  const precise = [...integerLetters, 'c'].flatMap((letter) =>
  {
    return amounts.slice(0, 2).map((amount) => `%.${amount}${letter}`);
  });
  const wrapped = [...integerLetters, 's'].map((letter) => `%${amounts[2]}.${amounts[2]}${letter}`);
  // The digits of a real are at most 100000000, and %g drops the zeros among them.
  const cut = ['%.1000000g', '%.2147483647g', '%!.2147483647g'];
  const calls = [...directives, ...precise, ...wrapped, ...cut].map((format) => ({
    name: 'format',
    words: [encodeText(format, 'UTF-8'), 'i:7'],
  }));

  return findLimitedDifferences(bench, { encoding: 'UTF-8', lengthLimit: DEFAULT_LENGTH_LIMIT }, calls);
};

export const formatCases = [
  ...createFunctionCases(81400, [
    { name: 'format with flags, widths, and precisions', buildQuestions: buildDirectiveQuestions },
    {
      name: 'format with random formats',
      buildQuestions: buildRandomQuestions,
      lengthLimit: RANDOM_LENGTH_LIMIT,
      isSame: isSameWordOrLength,
    },
    { name: 'quote and unistr_quote', buildQuestions: buildQuoteQuestions },
  ]),
  ...createLimitCases(81430, [
    { name: 'format around a small limit on the length', buildCalls: buildLimitedCalls },
  ]),
  {
    name: 'functions: format with widths and precisions past every limit',
    run: async (bench) => expectNoDifferences(await findHugeDifferences(bench)),
  },
];
