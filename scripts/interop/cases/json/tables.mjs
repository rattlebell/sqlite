import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { DEFAULT_LENGTH_LIMIT, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { elementTypes, firstBytes, labelA, nestJsonb, pickJsonbWord, pickJsonScalar, wrapJsonb } from '../../json.mjs';
import { createTopicCases } from '../../topics.mjs';
import { encodeBlob, encodeText, pickOperand, toHex, toSqlLiteral, toWordsSql } from '../../values.mjs';
import { pickDamagedWord } from './damage.mjs';
import { pickDamagedText, pickJsonWord, pickPathWord } from './reading.mjs';

// Each row of a table-valued function in its order, as the words of its columns, with the subtypes of those that an array
// or an object can be in.

const tableNames = ['json_each', 'json_tree', 'jsonb_each', 'jsonb_tree'];

const subtypeColumns = ['subtype(key)', 'subtype(value)'];

const everyColumn = [
  ...['rowid', 'key', 'value', 'type', 'atom', 'id', 'parent', 'fullkey', 'path', 'json', 'root'],
  ...subtypeColumns,
];

// The machine has NULL where there is no subtype, and the function gives 0.
const toColumnSql = (name) =>
{
  return subtypeColumns.includes(name) ? `nullif(${name}, 0)` : name;
};

// Those that a damaged element has too, so that the walk goes on behind it.
const placeColumns = ['rowid', 'type', 'id', 'parent', 'fullkey', 'path', 'root'];

// The columns whose size does not grow with the depth.
const smallColumns = ['rowid', 'key', 'type', 'atom', 'id', 'parent'];

// The rows a call with the words of its arguments gives. Without one it is the table alone.
const buildScan = (name, words, columns = everyColumn) =>
{
  const call = words.length === 0 ? name : `${name}(${words.map(toSqlLiteral).join(', ')})`;

  return {
    expression: `${columns.join(', ')} of ${call}`,
    sql: `SELECT ${toWordsSql(columns.map(toColumnSql))} FROM ${call};`,
    command: `scan ${name} ${columns.join(',')} ${words.join(',') || '-'}`,
  };
};

// The rows as the command scan parts them, with the error of a scan that fails behind them. sqlite3 writes that error
// at once and the rows only once it has many, so its line can stand before a row or within one.
const parseRows = (answer) =>
{
  const error = answer.match(/Error near line \d+: (.*)(?:\n|$)/u);
  const rows = answer.replace(error?.[0], '').split('\n').filter((row) => row !== '');

  return [...rows, ...(error === null ? [] : [`error ${error[1]}`])].join(';');
};

// Neither has a word for a scan without a row.
const isSameScan = (expected, actual) =>
{
  return expected.trimEnd() === actual;
};

// Roots that lead to an element in much of the random JSON.
const commonRoots = ['$', '$[0]', '$[1]', '$[#-1]', '$.a', '$.b', '$."a b"', '$[0][0]', '$[0].a', '$.a[0]'];

// Asks for count scans over JSON that pickWord gives, half of them with a root.
const buildRandomScans = (count, pickWord) => (random, encoding) =>
{
  return Array.from({ length: count }, () =>
  {
    const roots = random.pickFrom([
      () => [],
      () => [],
      () => [encodeText(random.pickFrom(commonRoots), encoding)],
      () => [pickPathWord(random, encoding)],
    ])();
    const columns = random.pickFrom([placeColumns, everyColumn]);

    return buildScan(random.pickFrom(tableNames), [pickWord(random, encoding), ...roots], columns);
  });
};

// Labels whose step needs quotes or an escape or not, and a double one, with the roots that lead to them.
const labelledJson = [
  '{"a":[10,{"b":[]},[[1],{}]],"a1":{"x":null},"1a":2,"":3,"a_b":4,"a.b":{"[c]":[5]},"é":{"a":6},"a":7,',
  '"q\\"q":{"z":8},"b\\\\s":[9],"\\u0061c":{"d":[0]},"ab[":[{"]":[1,2]}],"nul":{"nul":{}}}',
].join('');
const labelledRoots = [
  ...['$', '$.a', '$.a[0]', '$.a[1]', '$.a[1].b', '$.a[2]', '$.a[2][0]', '$.a[2][0][0]', '$.a[2][1]', '$.a[#-1]'],
  ...['$.a[#-1][#-2][0]', '$.a[02]', '$.a[3]', '$.a[#]', '$.a1', '$."a1".x', '$.1a', '$.""', '$.a_b', '$."a.b"'],
  ...['$."a.b"."[c]"', '$."a.b"."[c]"[0]', '$.é', '$.é.a', '$."q\\"q"', '$."q\\"q".z', '$."b\\\\s"', '$."b\\\\s"[0]'],
  ...['$.ac', '$."ac".d', '$.ac.d[0]', '$."ab["', '$."ab["[0]', '$."ab["[0]."]"', '$."ab["[0]."]"[1]', '$.nul.nul'],
  ...['', 'a', '.a', ' $', '$a', '$.', '$.a[', '$.a[0', "$.a[0]'x", '$.none[', '$."a', '$.a[1].b.c', '$..a', '$[0]'],
  ...['$\0.a', '$.a\0[0]'],
];

const buildLabelScans = (_, encoding) =>
{
  return tableNames.flatMap((name) => labelledRoots.map((root) =>
  {
    return buildScan(name, [encodeText(labelledJson, encoding), encodeText(root, encoding)]);
  }));
};

// Values that are no JSON, or JSON without an array and an object, as each of the arguments.
const buildValueScans = (random, encoding) =>
{
  const json = encodeText('{"5":[1],"a":2}', encoding);
  const pickScalar = () => encodeText(pickJsonScalar(random), encoding);
  // The error of a wrong root quotes it, so a root may end no line.
  const pickRoots = () =>
  {
    const words = Array.from({ length: 200 }, () => pickOperand(random, encoding));

    return words.filter((word) => /^[ir]:/u.test(word) || !/0[ad]/u.test(toHex(word)));
  };
  const calls = [[], ['null'], ['null', 'b:24'], [json, 'null'], [json, 'b:24'], [json, 'b:242e61'], ['b:', 'null']];

  return tableNames.flatMap((name) => [
    ...calls.map((words) => buildScan(name, words)),
    ...Array.from({ length: 500 }, () => buildScan(name, [pickOperand(random, encoding)])),
    ...pickRoots().map((root) => buildScan(name, [json, root])),
    ...Array.from({ length: 500 }, () => buildScan(name, [pickScalar()])),
  ]);
};

// The longest header, so that no size decides its length.
const LONGEST_HEADER_LENGTH = 9;

const wrapElements = (type, elements) =>
{
  return wrapJsonb(type, Buffer.concat(elements), LONGEST_HEADER_LENGTH);
};

const labelB = wrapJsonb(elementTypes.text, Buffer.from('b'));
const [one, two] = ['1', '2'].map((digit) => wrapJsonb(elementTypes.integer, Buffer.from(digit)));

// Damaged JSONB as it is, which mostly is none as a whole, and as an element in the middle of a sound container.
const pickAnyDamage = (random) =>
{
  const word = pickDamagedWord(random);
  const damaged = Buffer.from(toHex(word), 'hex');

  return random.pickFrom([
    word,
    encodeBlob(wrapElements(elementTypes.array, [one, damaged, two])),
    encodeBlob(wrapElements(elementTypes.object, [labelA, damaged, labelB, two])),
    // The damaged element is the label.
    encodeBlob(wrapElements(elementTypes.object, [labelA, one, damaged, two])),
  ]);
};

// Each first byte of a blob, and of an element in an array and in an object, with bytes behind it that could be a
// payload.
const buildShortScans = (_, encoding) =>
{
  const payloads = ['', '00', '1331', '176113', '0000000117', '00000000000000011700'];
  const roots = [[], [encodeText('$[1]', encoding)], [encodeText('$.a', encoding)]];
  const nothing = wrapJsonb(elementTypes.null, Buffer.alloc(0));
  const blobs = payloads.flatMap((payload) => firstBytes.flatMap((first) =>
  {
    const element = Buffer.from(`${first}${payload}`, 'hex');

    return [
      element,
      wrapElements(elementTypes.array, [nothing, element]),
      wrapElements(elementTypes.object, [labelA, element]),
    ];
  }));

  return blobs.flatMap((blob, i) => roots.flatMap((root) => [everyColumn, placeColumns].map((columns) =>
  {
    return buildScan(tableNames[i % tableNames.length], [encodeBlob(blob), ...root], columns);
  })));
};

// Around the 1000 of JSON_MAX_DEPTH, which binds the texts and the roots, and not a walk over JSONB.
const buildDeepScans = (_, encoding) =>
{
  const texts = [999, 1000, 1001].flatMap((depth) =>
  {
    const word = encodeText('['.repeat(depth) + ']'.repeat(depth), encoding);
    const roots = [depth - 2, depth - 1, depth].map((count) => encodeText(`$${'[0]'.repeat(count)}`, encoding));

    return [
      ...tableNames.map((name) => buildScan(name, [word], smallColumns)),
      ...tableNames.flatMap((name) => roots.map((root) => buildScan(name, [word, root], placeColumns))),
    ];
  });
  const containers = [
    { type: elementTypes.array, prefix: Buffer.alloc(0) },
    { type: elementTypes.object, prefix: labelA },
  ];
  const blobs = containers.flatMap(({ type, prefix }) =>
  {
    const nest = (depth) => encodeBlob(nestJsonb(depth, type, prefix, LONGEST_HEADER_LENGTH));

    return [
      buildScan('json_tree', [nest(100)]),
      buildScan('json_tree', [nest(300)], placeColumns),
      buildScan('jsonb_tree', [nest(5000)], ['rowid', 'type', 'id', 'parent']),
    ];
  });

  return [...texts, ...blobs];
};

export const jsonTableCases = createTopicCases({
  subject: 'tables',
  firstSeed: 82400,
  topics: [
    { name: 'JSON, texts', buildQuestions: buildRandomScans(8000, pickJsonWord) },
    { name: 'JSON, texts with damaged characters', buildQuestions: buildRandomScans(4000, pickDamagedText) },
    { name: 'JSON, JSONB in every form', buildQuestions: buildRandomScans(6000, pickJsonbWord) },
    { name: 'JSON, damaged JSONB', buildQuestions: buildRandomScans(16000, pickAnyDamage) },
    { name: 'JSON, short blobs', buildQuestions: buildShortScans },
    { name: 'JSON, labels and roots', buildQuestions: buildLabelScans },
    { name: 'JSON, values of SQL', buildQuestions: buildValueScans },
    { name: 'JSON, deep nesting', buildQuestions: buildDeepScans },
  ],
  check: async (bench, { buildQuestions }, { encoding, random }) =>
  {
    const { sqlite } = await openFunctions(bench, { encoding: encoding });
    const tables = bench.startTestProgram('tables');
    await expectAnswer(tables, `open ${encoding} ${DEFAULT_LENGTH_LIMIT}`, 'ok');
    const programs = {
      sqlite: { ask: async (sql) => parseRows(await sqlite.ask(sql)) },
      functions: tables,
      encoding: encoding,
    };
    expectNoDifferences(await findAnswerDifferences(programs, buildQuestions(random, encoding), isSameScan));
  },
});
