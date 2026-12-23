import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { buildCall, DEFAULT_LENGTH_LIMIT, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
import { buildEdgeValues, encodeText, pickOperand, toSqlLiteral, toWordSql } from '../../values.mjs';

const DIRECTIVE_ROUNDS = 3;
const RANDOM_CALLS = 30_000;
const LIMITED_CALLS = 20_000;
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
].map((number) =>
{
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleBE(number);

  return `r:${bytes.toString('hex')}`;
});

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

// UTF-8 whose characters are cut, too long, or without a start.
const damagedHex = [
  ...['80', '8080', '6180', 'c3', 'c361', 'e282', 'e28261', 'f09f99', 'f09f998280', 'c3a9a9a9a9a9', 'ff80'],
];

const buildTextWords = (encoding) =>
{
  return [
    ...['null', 'b:', 'b:0061', 'b:27c327', 'i:-12', 'r:3ff8000000000000'],
    ...texts.map((text) => encodeText(text, encoding)),
    ...damagedHex.flatMap((hex) => [`t:${hex}`, `b:${hex}`]),
  ];
};

const buildFormatCall = (name, format, encoding, words) =>
{
  return buildCall({ name: name, words: [encodeText(format, encoding), ...words] });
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
      const pickWord = () => random.pickFrom([words, words, words, edges, [pickOperand(random, encoding)]]);

      return directives.map((directive) => ({ directive: directive, word: random.pickFrom(pickWord()) }));
    });
  });

  return Array.from({ length: Math.ceil(calls.length / CALLS_IN_A_STATEMENT) }, (_, i) =>
  {
    const part = calls.slice(i * CALLS_IN_A_STATEMENT, (i + 1) * CALLS_IN_A_STATEMENT);
    const format = part.map(({ directive }) => `${directive}|`).join('');

    return buildFormatCall('format', format, encoding, part.map(({ word }) => word));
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

const buildRandomQuestions = (random, encoding, count) =>
{
  const pickWord = buildWordPick(random, encoding);
  const isShort = `octet_length(v) < ${FIRST_LONG_LENGTH}`;
  const answerSql = `CASE WHEN ${isShort} THEN ${toWordSql('v')} ELSE octet_length(v) END`;

  return Array.from({ length: count }, () =>
  {
    const words = Array.from({ length: random.pickBelow(8) }, pickWord);
    const call = buildFormatCall(random.pickFrom(['format', 'printf']), pickFormat(random), encoding, words);

    return { ...call, sql: `WITH r(v) AS MATERIALIZED (SELECT ${call.expression}) SELECT ${answerSql} FROM r;` };
  });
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

const edgeCalls = [
  { name: 'format', words: [] },
  { name: 'format', words: ['null'] },
  { name: 'format', words: ['null', 'i:1'] },
  { name: 'printf', words: ['i:12'] },
  { name: 'printf', words: ['b:256425640064', 'i:1'] },
];

// Near its limit sqlite3 answers with the length alone: a row, or the hexadecimal digits of the text, are longer than
// the text and would fail for their own length.
const buildLimitedCall = (call) =>
{
  return { ...call, sql: `SELECT octet_length(${call.expression});` };
};

const isSameLength = (expected, actual) =>
{
  const word = actual.match(/^ok t:([0-9a-f]*)$/u);

  return expected === (word === null ? actual : `ok ${word[1].length / 2}`);
};

const isSameWordOrLength = (expected, actual) =>
{
  return /^ok \d+$/u.test(expected) ? isSameLength(expected, actual) : expected === actual;
};

// A statement has to fit into the limit too, so none is below 60.
const limits = [60, 61, 70, 100, 127, 128, 129, 300, 1199, 1200, 1201, 2500, 5003];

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

const buildLimitedCalls =(random, encoding, limit) =>
{
  const count = Math.floor(LIMITED_CALLS / limits.length);

  return Array.from({ length: count }, () =>
  {
    // In UTF-16 a text of half the limit has all of it, and a quote or a control character makes the answer longer.
    const unitLength = encoding === 'UTF-8' ? 1 : 2;
    const mostCharacters = Math.floor(limit / unitLength);
    const length = Math.max(0, mostCharacters - random.pickBelow(random.pickFrom([10, mostCharacters])));
    const base = random.pickFrom(['a', "a'", 'a\\', 'a\n', 'aaaaaaaaa\u0001', '"abc']).repeat(length).slice(0, length);
    const word = random.pickFrom([
      encodeText(base, encoding),
      encodeText(base, encoding),
      `b:${'ab'.repeat(Math.floor((limit * (2 + random.pickBelow(3))) / 8))}`,
      ...[random.pickFrom(integerWords), random.pickFrom(realWords)],
    ]);
    const name = random.pickFrom(['quote', 'unistr_quote', 'format', 'format', 'format', 'format']);
    const format = pickLimitedFormat(random, limit);
    const formatFits = format.length * unitLength <= limit;

    return name === 'format' && formatFits
      ? { name: name, words: [encodeText(format, encoding), word, word], columns: 'f,a,a' }
      : { name: name === 'format' ? 'quote' : name, words: [word], columns: 'a' };
  });
};

// The operands stand in a table, which sqlite3 fills before it gets the limit, so that each statement is short.
const askLimited = async (programs, calls, limit) =>
{
  const { sqlite } = programs;
  const rows = calls.map(({ words }, i) =>
  {
    return `(${i + 1}, ${toSqlLiteral(words.length === 1 ? 'null' : words[0])}, ${toSqlLiteral(words.at(-1))})`;
  });
  await expectAnswer(sqlite, `.limit length ${DEFAULT_LENGTH_LIMIT}`, '');
  await expectAnswer(sqlite, 'CREATE TEMP TABLE t(id INTEGER PRIMARY KEY, f, a);', '');
  await expectAnswer(sqlite, `INSERT INTO t VALUES ${rows.join(', ')};`, '');
  await expectAnswer(sqlite, `.limit length ${limit}`, '');
  const questions = calls.map(({ name, words, columns }, i) => ({
    ...buildCall({ name: name, words: words }),
    sql: `SELECT octet_length(${name}(${columns}))FROM t WHERE id=${i + 1};`,
  }));

  return findAnswerDifferences(programs, questions, isSameLength);
};

const findLimitedDifferences = async (bench, encoding, seed) =>
{
  const random = createRandom(seed);
  const differences = [];

  for (const limit of limits)
  {
    const programs = await openFunctions(bench, { encoding: encoding, lengthLimit: limit });
    const found = await askLimited(programs, buildLimitedCalls(random, encoding, limit), limit);
    differences.push(...found.map((difference) => `under the limit ${limit}: ${difference}`));
  }

  return differences;
};

const findHugeDifferences = async (bench) =>
{
  const programs = await openFunctions(bench, { encoding: 'UTF-8' });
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
  const questions = [...directives, ...precise, ...wrapped, ...cut].map((format) =>
  {
    return buildLimitedCall(buildFormatCall('format', format, 'UTF-8', ['i:7']));
  });

  return findAnswerDifferences(programs, questions, isSameLength);
};

const findDifferencesOf = async (bench, params) =>
{
  const { encoding, seed, buildQuestions, lengthLimit, isSame } = params;
  bench.steps.push(`seed ${seed}`);
  const programs = await openFunctions(bench, { encoding: encoding, lengthLimit: lengthLimit });

  return findAnswerDifferences(programs, buildQuestions(createRandom(seed), encoding), isSame);
};

export const formatCases = [
  ...encodings.flatMap((encoding, i) => [
    {
      name: `format: each conversion with flags, widths, and precisions in ${encoding}`,
      run: async (bench) =>
      {
        const params = { encoding: encoding, seed: 81400 + i, buildQuestions: buildDirectiveQuestions };
        expectNoDifferences(await findDifferencesOf(bench, params));
      },
    },
    {
      name: `format: random formats in ${encoding}`,
      run: async (bench) =>
      {
        const buildQuestions = (random) =>
        {
          return [...edgeCalls.map(buildCall), ...buildRandomQuestions(random, encoding, RANDOM_CALLS)];
        };
        const params = { encoding: encoding, seed: 81410 + i, buildQuestions: buildQuestions };
        const limited = { ...params, lengthLimit: RANDOM_LENGTH_LIMIT, isSame: isSameWordOrLength };
        expectNoDifferences(await findDifferencesOf(bench, limited));
      },
    },
    {
      name: `format: quote and unistr_quote in ${encoding}`,
      run: async (bench) =>
      {
        const params = { encoding: encoding, seed: 81420 + i, buildQuestions: buildQuoteQuestions };
        expectNoDifferences(await findDifferencesOf(bench, params));
      },
    },
    {
      name: `format: lengths around a small limit in ${encoding}`,
      run: async (bench) => expectNoDifferences(await findLimitedDifferences(bench, encoding, 81430 + i)),
    },
  ]),
  {
    name: 'format: widths and precisions past every limit',
    run: async (bench) => expectNoDifferences(await findHugeDifferences(bench)),
  },
];
