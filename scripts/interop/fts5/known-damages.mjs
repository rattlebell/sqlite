import { buildNumbers } from '../planner/sql-parts.mjs';
import { createCommandWriter } from './commands.mjs';

// Damaged databases after those that SQL writes in fts5corrupt*.test in the sources of SQLite, some of them smaller
// than there. The dumps of whole files and the random bytes of these tests are not here. A database has a table t that
// setup makes, one damage after the other, each to the table as setup leaves it, two words and a rowid for
// buildDamageStatements, and in statements what the test asks beside them. strictCount and readOnCount are the
// answers that differ for a reason, as expectStatedDifferences takes them.

const FIRST_LEAF = 137438953473;

const createTable = (options = 'x') => `CREATE VIRTUAL TABLE t USING fts5(${options})`;

const command = createCommandWriter('t');

const smallPages = command('pgsz', 32);
const secureDelete = command('secure-delete', 1);

// Setup runs in one transaction, and until its end FTS5 holds the rows in memory.
const writeOut = ['COMMIT', 'BEGIN'];

const insertTexts = (...texts) => texts.map((text) => `INSERT INTO t VALUES('${text}')`);

const insertRows = (count, text) =>
{
  return `${buildNumbers(count)} INSERT INTO t(rowid, x) SELECT i, ${text} FROM n`;
};

const writeBlock = (block, where = `id = ${FIRST_LEAF}`) =>
{
  return `UPDATE t_data SET block = CAST(${block} AS BLOB) WHERE ${where}`;
};

const replaceInBlock = (from, to) => writeBlock(`unhex(replace(hex(block), '${from}', '${to}'))`);

const zeros = (count) => `zeroblob(${count})`;

const repeatHex = (byte, count) => `x'${byte.repeat(count)}'`;

const doclistIndexCondition = 'id & (1 << 36) <> 0';

const writeLeafCondition = (place) =>
{
  const leaves = `SELECT id FROM t_data WHERE id > 10 AND NOT (${doclistIndexCondition})`;

  return `id = (${leaves} ORDER BY id LIMIT 1 OFFSET ${place})`;
};

// The segment 1 with the leaves from 1 on, which nothing in t_idx names.
const writeSegment = (...leaves) =>
{
  const rows = leaves.map((leaf, place) => `(${FIRST_LEAF + place}, CAST(${leaf} AS BLOB))`);

  return [
    'DELETE FROM t_data WHERE id > 10',
    'DELETE FROM t_idx',
    writeBlock(`x'0000000001010100010101${leaves.length.toString(16).padStart(2, '0')}'`, 'id = 10'),
    `INSERT INTO t_data VALUES${rows.join(', ')}`,
  ];
};

const hexDigit = (place) => `(instr('0123456789ABCDEF', substr(hex(block), ${place}, 1)) - 1)`;
const contentLength = `(${hexDigit(7)} * 16 + ${hexDigit(8)})`;

const leafEdits = [
  "x'0E'",
  ...['00000000', 'FFFFFFFF', '4445', '0001', 'FFFF'].map(
    (header) => `x'${header}' || substr(block, ${header.length / 2 + 1})`,
  ),
  ...[1, 10].map((count) => `substr(block, 1, length(block) - ${count})`),
  "substr(block, 1, length(block) - 1) || x'7F'",
  ...['02', '64'].map((offset) => `substr(block, 1, ${contentLength}) || x'${offset}'`),
];

const damageLeaves = (places) => places.flatMap((place) => [
  `DELETE FROM t_data WHERE ${writeLeafCondition(place)}`,
  ...leafEdits.map((block) => writeBlock(block, writeLeafCondition(place))),
]);

const spreadWords = "printf('xa%d xb%d xa xb%d', i % 5, i * 7 % 5, i)";

// The levels of the doclist index of leaf 1 above its lowest one, of which only the highest says that it is that.
const writeIndexLevels = (count) => `INSERT INTO t_data(id, block)
  ${buildNumbers(count)}
  SELECT 206158430209 + i * 2147483648, iif(i = ${count}, x'000101', x'010101') FROM n`;

const structureWith = (hex) => writeBlock(`x'${hex}'`, 'id = 10');

const longWord = `printf('%.*c', 104, 'a')`;

const putVirtualTable = (table, module) => [`DROP TABLE ${table}`, `CREATE VIRTUAL TABLE ${table} USING ${module}`];

const putVirtualTables = (...shadowTables) => shadowTables.flatMap((name) =>
  ['fts5(x)', 'fts5(k, v)'].map((module) => putVirtualTable(`t_${name}`, module)));

const virtualIndex = putVirtualTable('t_idx', 'fts5(x)');
const virtualIndexBelow = [...virtualIndex, ...putVirtualTable('t_idx_idx', 'fts5(x)')];

const moveAndDrop = [
  'ALTER TABLE t RENAME TO moved',
  'SELECT name FROM sqlite_schema',
  'DROP TABLE moved',
  'SELECT name FROM sqlite_schema',
];

export const knownDamages = [
  {
    name: 'each leaf of a table with small pages',
    words: ['xa', 'xb1'],
    rowid: 9,
    setup: [createTable(), smallPages, insertRows(24, spreadWords)],
    damages: damageLeaves([0, 1, 4]),
    // A list that goes on over the next term of its leaf, or over a row that begins on a later one.
    strictCount: 20,
  },
  {
    name: 'each leaf of a doclist under secure delete',
    words: ['a', 'b'],
    rowid: 123,
    setup: [
      createTable(), smallPages, secureDelete,
      ...[123, 124].map((rowid) => `INSERT INTO t(rowid, x) VALUES(${rowid}, '${'a b '.repeat(30)}')`),
    ],
    damages: damageLeaves([0, 1, 2]),
    // As with the leaves above.
    strictCount: 22,
  },
  {
    name: 'the last leaf cut to each length',
    words: ['xa', 'xb1'],
    rowid: 9,
    setup: [createTable(), smallPages, insertRows(24, spreadWords)],
    damages: Array.from({ length: 20 }, (_, length) => writeBlock(
      `substr(block, 1, ${length})`,
      `id = (SELECT max(id) FROM t_data WHERE NOT (${doclistIndexCondition}))`,
    )),
  },
  {
    name: 'a structure with fewer leaves than there are',
    words: ['x1', 'x2'],
    rowid: 9,
    setup: [createTable(), smallPages, insertRows(24, "'x' || i || ' x1'"), command('optimize')],
    damages: Array.from({ length: 8 }, (_, count) => writeBlock(
      `substr(block, 1, length(block) - 1) || unhex(printf('%02x', ${count}))`,
      'id = 10',
    )),
    // A step to a later row reads no list between. SQLite reads each, and with it the leaf behind the last one that
    // the structure names, where it then goes on.
    readOnCount: 1,
  },
  {
    name: 'rows and records beside the index',
    words: ['one', 'two'],
    rowid: 3,
    setup: [createTable(), ...insertTexts('one two', 'one one', 'two', 'one one one one')],
    damages: [
      'DELETE FROM t_content WHERE id = 1',
      "UPDATE t_docsize SET sz = x'' WHERE id = 2",
      "UPDATE t_data SET block = x'0402' WHERE id = 1",
      "UPDATE t_data SET block = x'0002' WHERE id = 1",
      'UPDATE t_data SET id = 0 WHERE id = 1',
      "UPDATE t_data SET block = 'hello world' WHERE id = 10",
      "UPDATE t_config SET v = 555 WHERE k = 'version'",
      'DELETE FROM t_config',
      structureWith('FFFFFFFF0101010001010101'),
      structureWith('123456780105060002450108'),
      structureWith('123456780205060001450108'),
      structureWith('000000000103030003010187FFFFFF7F020101030101'),
    ],
    statements: ["SELECT * FROM t('one two') ORDER BY rank", 'SELECT * FROM t', 'DROP TABLE t'],
  },
  {
    name: 'a virtual table in the place of a shadow table',
    words: ['one', 'two'],
    rowid: 1,
    setup: [createTable(), ...insertTexts('one two', 'two')],
    damages: [
      ...putVirtualTables('data', 'idx', 'content', 'docsize', 'config'),
      // Without a row nothing but the count and what empties a shadow table comes to these.
      ...putVirtualTables('idx', 'docsize').map((damage) => ['DELETE FROM t', ...damage]),
    ],
    statements: moveAndDrop,
  },
  {
    name: 'a virtual table in the place of a shadow table without the text',
    words: ['one', 'two'],
    rowid: 1,
    setup: [createTable("x, content=''"), ...insertTexts('one two', 'two')],
    damages: putVirtualTables('data', 'idx', 'docsize'),
    statements: [command('delete-all'), ...moveAndDrop],
  },
  {
    name: 'names in the way of what a virtual table in the place of a shadow table keeps',
    words: ['one', 'two'],
    rowid: 1,
    setup: [createTable(), ...insertTexts('one two', 'two')],
    damages: [
      [...virtualIndex, 'CREATE VIEW v AS SELECT * FROM t_idx_data'],
      [...virtualIndex, 'CREATE TABLE moved_idx_data(x)'],
      [...virtualIndexBelow, 'CREATE VIEW v AS SELECT * FROM t_idx_idx_data'],
      [...virtualIndexBelow, 'CREATE TABLE moved_idx_idx_data(x)'],
    ],
    statements: moveAndDrop,
  },
  {
    name: 'a content table of the user under the name of a shadow table',
    words: ['one', 'two'],
    rowid: 1,
    setup: [
      'CREATE TABLE t_content(id INTEGER PRIMARY KEY, x)', "INSERT INTO t_content VALUES(1, 'one two'), (2, 'two')",
      createTable("x, content='t_content', content_rowid='id'"), command('rebuild'),
      'CREATE VIEW v AS SELECT x FROM t_content',
    ],
    damages: ['UPDATE t_content SET x = NULL WHERE id = 2', 'CREATE TABLE moved_content(x)'],
    statements: ['SELECT * FROM v', ...moveAndDrop, 'SELECT * FROM v'],
  },
  {
    name: 'a table of the user under the name of the sizes that a table does not keep',
    words: ['one', 'two'],
    rowid: 1,
    setup: [
      'CREATE TABLE t_docsize(x)', "INSERT INTO t_docsize VALUES('one')", createTable('x, columnsize=0'),
      ...insertTexts('one two', 'two'), 'CREATE VIEW v AS SELECT x FROM t_docsize',
    ],
    damages: ['UPDATE t_docsize SET x = NULL', 'CREATE TABLE moved_docsize(x)'],
    statements: ['SELECT * FROM v', ...moveAndDrop, 'SELECT * FROM v'],
  },
  {
    name: 'a doclist index of 32 levels',
    words: ['a', 'x'],
    rowid: 100,
    setup: [
      createTable(), smallPages, insertRows(200, "CASE WHEN i % 10 = 0 OR i = 1 THEN 'a b c x' ELSE 'a b c' END"),
      ...writeOut,
      writeBlock("x'01' || substr(block, 2)", 'id = 206158430209'),
    ],
    damages: [writeIndexLevels(32), writeIndexLevels(31)],
    statements: ["SELECT rowid FROM t WHERE t MATCH 'a AND x'"],
  },
  {
    name: 'a doclist index that is empty, goes on behind the last leaf, or names others',
    words: ['a', 'd'],
    rowid: 500,
    setup: [createTable(), smallPages, insertRows(600, "'a b c d'"), command('optimize')],
    damages: [
      "x''",
      `x'0087FFFFFE0001' || ${zeros(256)} || x'01'`,
      `substr(block, 1, 6) || ${zeros(40)} || x'8080'`,
      "substr(block, 1, length(block) - 2) || x'0000'",
    ].map((block) => writeBlock(block, doclistIndexCondition)),
    // Pages of a doclist index out of order, which one query meets a row before SQLite fails too.
    strictCount: 1,
    readOnCount: 1,
  },
  {
    name: 'a header that names a row behind the leaf',
    words: ['abc', 'def'],
    rowid: 300,
    setup: [createTable('x, y'), `${insertRows(500, "replace(printf('%.10c', 'a'), 'a', 'abc ')")}`,
      "UPDATE t SET y = 'def def def' WHERE rowid < 400"],
    damages: [0, 1, 2, 3].map((place) => writeBlock("x'4E20' || substr(block, 3)", writeLeafCondition(place))),
    statements: ["SELECT rowid FROM t('def') ORDER BY rowid DESC"],
  },
  {
    name: 'terms that a secure delete reads',
    words: ['abc', 'b'],
    rowid: 1,
    setup: [createTable(), secureDelete, ...insertTexts('abc', 'b d d d')],
    damages: [writeBlock("x'0000001A04306162630102025501620202020101640206030303040806'")],
  },
  {
    name: 'rows without lists that a secure delete reads',
    words: ['vulnerabilitytest', 'none'],
    rowid: 5000,
    setup: [createTable('x, detail=none'), insertRows(8000, "'vulnerabilitytest'"), command('optimize'), secureDelete],
    damages: ["x'FFFF' || substr(block, 3)", `x'00040f7d9f49' || ${repeatHex('01', 3958)} || x'80'`].map(
      (block) => writeBlock(block, writeLeafCondition(1)),
    ),
    statements: ['DELETE FROM t WHERE rowid = 7999'],
  },
  {
    name: 'a term that is as long as its leaf',
    words: [`${'a'.repeat(300)}`, 'b'],
    rowid: 1,
    setup: [createTable(), secureDelete, ...insertTexts('a'.repeat(300)), command('optimize')],
    damages: [
      writeBlock(`x'00000fce9f4830' || ${repeatHex('61', 4039)} || x'0487ffffff7f'`),
      writeBlock("x'000000100430616161010187ffffff7f0406'"),
      writeBlock("x'00000009043061616104ffffffff07'"),
    ],
  },
  {
    name: 'a merge with tombstones that count too many pages',
    words: ['a', 'c'],
    rowid: 2,
    setup: [
      createTable("x, content='', contentless_delete=1"),
      ...[1, 2].map((rowid) => `INSERT INTO t(rowid, x) VALUES(${rowid}, 'a b c d e f g h')`),
      command('optimize'), 'DELETE FROM t WHERE rowid = 1',
    ],
    damages: ['819C9B95A800', '019282AFF9A000', '01818180808013'].map((pages) => writeBlock(
      `substr(block, 1, 18) || x'${pages}' || x'0102'`, 'id = 10',
    )).concat("UPDATE t_data SET block = x'0000000020000000' || substr(block, 9) WHERE id > 1000000000000"),
    statements: ["SELECT * FROM t('c d e')"],
    // SQLite takes memory for all the pages before it reads one, and has too little, or takes a page that is too short.
    strictCount: 13,
    // Out of memory ends its transaction, so its ROLLBACK fails.
    readOnCount: 2,
  },
  {
    name: 'a list that goes on over leaves without a row',
    words: ['a', 'b'],
    rowid: 1,
    setup: [
      createTable(), smallPages, `INSERT INTO t(rowid, x) VALUES(1, '${'a '.repeat(200)}')`, ...writeOut,
      ...Array.from({ length: 5 }, () => `INSERT INTO t_data SELECT max(id) + 1, ${zeros(4)} FROM t_data`),
      `INSERT INTO t_data SELECT max(id) + 1, x'00000080' || ${repeatHex('CC', 140)} FROM t_data`,
    ],
    damages: [replaceInBlock('023061018310', '023061018370')],
  },
  {
    name: 'a term that ends behind its leaf',
    words: ['aaaa', 'cccccccccccccccccccccccccccccccccccccccccccccccc'],
    rowid: 3,
    setup: [createTable(), ...insertTexts('aaaa', 'bbbb', 'cccc')],
    damages: [replaceInBlock('010463636363', '017F63636363')],
  },
  {
    name: 'other headers for the leaves of one doclist',
    words: ['shared', 'word1'],
    rowid: 9,
    setup: [
      createTable(), command('pgsz', 64), insertRows(80, "'shared word' || (i % 10) || ' shared'"), command('optimize'),
    ],
    damages: [0, 1, 2, 3, 4].map((place) => writeBlock(
      "unhex(printf('%04X', length(block) + 50) || '7FFF') || substr(block, 5)", writeLeafCondition(place),
    )),
  },
  {
    name: 'a key that is longer than every term',
    words: ['a', 'c'],
    rowid: 1,
    setup: [createTable(), command('pgsz', 64), insertRows(10, "'a b b a c c d'")],
    damages: [`UPDATE t_idx SET term = x'306162' || ${zeros(5000)} WHERE segid = 1 AND pgno = 2`],
  },
  {
    name: 'terms that do not ascend or share what they have not',
    words: ['abc', 'abcdef'],
    rowid: 1,
    setup: [createTable(), ...insertTexts('abc abcdef abcdefghi')],
    damages: [
      '0000001C043061626301020204036465660102035003676869010204040808',
      '0000001C043061626301020204036465660102030750676869010204040808',
      '0000001C043061626301020204036465660102030707676869010204040850',
      '0000001C503061626301020204036465660102030707676869010204040808',
      '000000180630626262626201020201056161616161010203040A',
    ].map((block) => writeBlock(`x'${block}'`)),
  },
  {
    name: 'leaves that name each other for a secure delete',
    words: ['a', 'b'],
    rowid: 5,
    setup: [createTable(), secureDelete, "INSERT INTO t(rowid, x) VALUES(5, 'b')"],
    damages: [
      ["x'0000000702306204'", `x'00cf000705020207' || ${zeros(199)}`],
      ["x'0000001c02306101020200fffffffffffffffffb00000000000000000406'"],
      [`x'0000001c023061010202050178' || ${zeros(15)} || x'0406'`],
    ].map((leaves) => writeSegment(...leaves)),
  },
  {
    name: 'a term behind which no row begins',
    words: ['a'.repeat(104), 'b'],
    rowid: 1,
    setup: [createTable(), `INSERT INTO t(rowid, x) VALUES(1, ${longWord})`,
      `INSERT INTO t_data VALUES(${FIRST_LEAF + 1}, CAST(x'005a005a' || ${zeros(86)} AS BLOB))`],
    damages: [structureWith('000000000101010001010102')],
  },
  {
    name: 'lists of one term that do not fit into each other',
    words: ['tok1', 'tok2'],
    rowid: 1,
    setup: [createTable('a, b, c, d, e, f, g'),
      "INSERT INTO t(rowid, a, b, c, d) VALUES(1, 'tok1', 'tok2', 'tok1', 'tok2')"],
    damages: [writeBlock(
      `x'000003460530746f6b31' || ${repeatHex('0102800106808002', 75)} || x'040132' || x'010202' ||
        ${repeatHex('020202', 74)} || x'04845e'`,
    )],
  },
  {
    name: 'lists that name columns and places that are not there',
    words: ['apple', 'b'],
    rowid: 1,
    setup: [createTable('a, b, c'), ...[1, 2].map(() => "INSERT INTO t VALUES('apple', 'apple b', 'apple')")],
    damages: [
      `x'0000005A0230610181000203' || ${repeatHex('03', 62)} || x'01016201060101020101630106010202044608'`,
      "x'0000002806306170706C65013605000105000105000105000105000105000105000105000105000104'",
      `x'00000400023061' || x'01BF70' || ${repeatHex('80', 1015)} || x'04877C'`,
      "x'0000001906306170706C65017002020202020202020202020204'",
    ].map((block) => writeBlock(block)),
    statements: ["SELECT rowid FROM t WHERE t MATCH '{a c} : apple'", "SELECT rowid FROM t WHERE t MATCH '{a b}: ^a'"],
    // A list that ends within a number, where a query over some columns reads it, and two that go on over the next term.
    strictCount: 3,
  },
  {
    name: 'three segments of rows that the content has too',
    words: ['g', 'h'],
    rowid: 2,
    setup: [
      createTable('a, b UNINDEXED, c, tokenize = "porter ascii"'),
      "INSERT INTO t VALUES('a b c', 'd e f', 'g h i'), ('g h i', 'a b c', 'g h i'), ('a b c', 'g h i', 'g h i')",
    ],
    damages: [[
      'DELETE FROM t_data WHERE id > 10',
      'DELETE FROM t_idx',
      "UPDATE t_data SET block = x'03090009' WHERE id = 1",
      structureWith('000000000103030003010101020101030101'),
      `INSERT INTO t_data VALUES
        (137438953473, x'0000002e023061011202010162010203010163010204010167010601020201016801050102030101690106010204040606060808'),
        (274877906945, x'0000001f02306702080201020201016802080301020301016a420804010204040909'),
        (412316860417, x'0000002e023061030202010162030203010163030204010167030601020201016803060102030101690306010204040606060808')`,
      "INSERT INTO t_idx VALUES(1, x'', 2), (2, x'', 2), (3, x'', 2)",
    ]],
    statements: ["SELECT snippet(t, -1, '.', '..', '', 2) FROM t('g h') ORDER BY rank"],
    // The list of the last term of the first leaf goes on over the next one, with which SQLite finds the texts.
    strictCount: 2,
  },
  {
    name: 'columns that are not there with detail=column',
    words: ['apple', 'b'],
    rowid: 1,
    setup: [createTable('a, b, c, d, detail=column'), "INSERT INTO t VALUES('apple', 'apple', 'apple b', 'apple')"],
    damages: [writeBlock(
      "x'0000002806306170706C65013605000105000105000105000105000105000105000105000105000104'",
    )],
    statements: ["SELECT rowid FROM t WHERE t MATCH '{a d} : apple'"],
  },
  // From here on the databases are of this repository, since no test of SQLite has them.
  {
    name: 'a table of sizes without its key',
    words: ['one', 'two'],
    rowid: 1,
    setup: [createTable(), ...insertTexts('one two', 'one')],
    damages: [[], ["INSERT INTO t_docsize VALUES(1, x'00')"]].map((rows) => [
      'DELETE FROM t', 'DROP TABLE t_docsize', 'CREATE TABLE t_docsize(k, sz)', ...rows,
    ]),
  },
];
