import { createCommandWriter } from '../../fts5/commands.mjs';
import { compareSearches } from '../../fts5/sessions.mjs';
import { createTopicCases } from '../../topics.mjs';

// Statements over tables of FTS5, topic by topic, which the random ones do not reach. The rows of the tables that FTS5
// keeps for the tables of a topic are compared behind them.

const command = createCommandWriter('ft');

const rows = [
  "(1, 'one two three', 'two two', NULL)",
  "(2, 'Häuser am Fluß', 'the river runs', 5)",
  "(-3, 'one one one', '', 'three')",
  "(-9223372036854775808, 'last', 'first', 'two three')",
];

// Behind this one SQLite gives a new row a random rowid.
const lastRow = "(9223372036854775807, 'x y z', 'z y x', 'one two')";

const plainTable = ['CREATE VIRTUAL TABLE ft USING fts5(a, b, c)', `INSERT INTO ft(rowid, a, b, c) VALUES ${rows.join(', ')}`];

const topics = [
  {
    name: 'declarations and their faults',
    statements: [
      ...[
        ...['a, b, prefix=3, prefix="1 2"', 'a, "b c", [d], `e`', "a, tokenize='unicode61 tokenchars ''-_'''"],
        ...['a, a', '', 'a, rank', 'a, rowid', 'a, nope=1', 'a b c', "a, tokenize='nope'", 'a, tokenize=porter ascii'],
        ...['a, prefix=0', 'a, prefix=1000', "a, prefix='1,2'", 'a, detail=none, detail=full', 'a, detail=some'],
        ...["a, content='', contentless_delete=2", 'a, contentless_delete=1', 'a, contentless_unindexed=1', 'a, columnsize=2'],
        ...["a, content='', contentless_delete=1, columnsize=0", 'a UNINDEXED', 'a, "a" UNINDEXED', "'a', b", 'a, tokendata=1'],
        ...["a, tokenize='trigram remove_diacritics 1 case_sensitive 1'", "a, tokenize='trigram nope 1'", 'a, content=none'],
      ].flatMap((columns, i) => [`CREATE VIRTUAL TABLE t${i} USING fts5(${columns})`, `INSERT INTO t${i}(rowid) VALUES(3)`]),
      "SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name",
    ],
    tables: ['t0', 't1', 't2'],
  },
  {
    name: 'a table that gets another name and goes',
    setup: plainTable,
    statements: [
      ...['ALTER TABLE ft RENAME TO other', "SELECT rowid FROM other WHERE other MATCH 'one'"],
      ...["INSERT INTO other(a) VALUES('one more')", createCommandWriter('other')('integrity-check')],
      ...['BEGIN', "INSERT INTO other(a) VALUES('waits')", 'ALTER TABLE other RENAME TO "ft"', 'COMMIT'],
      ...['CREATE VIRTUAL TABLE gone USING fts5(a)', "INSERT INTO gone VALUES('x')", 'DROP TABLE gone'],
      'SELECT name FROM sqlite_schema ORDER BY name',
    ],
    tables: ['ft'],
  },
  {
    name: 'special commands and settings',
    setup: plainTable,
    statements: [
      ...['pgsz', 'automerge', 'usermerge', 'crisismerge', 'hashsize', 'deletemerge', 'secure-delete', 'insttoken', 'nope', '']
        .flatMap((name) => ['NULL', '-1', '0', '1', '16', '17', '1000', '65537', "'4'", "'x'", '3.7'].map((value) => command(name, value))),
      ...["'bm25(10.0)'", "'bm25'", "'nope()'", "'bm25('", "'bm25(''x'', NULL, x''00'')'", '7', 'NULL', "''"].flatMap((rank) => [
        command('rank', rank),
        "SELECT rowid, rank FROM ft WHERE ft MATCH 'one OR two' ORDER BY rank",
        "SELECT rowid, rank FROM ft('two', 'bm25(1.0, 5.0)')",
      ]),
      "INSERT INTO ft(ft, a) VALUES('optimize', 'x')",
      "INSERT INTO ft(ft, rowid, a, b, c) VALUES('delete', 1, 'one two three', 'two two', NULL)",
      ...["INSERT INTO ft(ft, rowid) VALUES('delete', 'x')", command('integrity-check')],
      ...[command('integrity-check', '1'), command('integrity-check', '0'), command('delete-all')],
      ...[command('rebuild'), command('integrity-check')],
      ...["INSERT INTO ft(ft) VALUES(x'6f7074696d697a65')", 'INSERT INTO ft(ft) VALUES(5)', 'INSERT INTO ft(rank) VALUES(5)'],
    ],
    tables: ['ft'],
  },
  {
    name: 'LIKE and GLOB',
    setup: [
      ...['', ', detail=none', ', detail=column'].flatMap((detail, i) => [
        `CREATE VIRTUAL TABLE t${i} USING fts5(a, b, tokenize=trigram${detail})`,
        `INSERT INTO t${i} VALUES('Abcdef ghi', 'xyz'), ('abc', 'ABCDEF'), ('Straße 100%', 'häuser'), (NULL, 'cde')`,
      ]),
      "CREATE VIRTUAL TABLE t3 USING fts5(a, b, tokenize='trigram case_sensitive 1')",
      "INSERT INTO t3 VALUES('Abcdef', 'x'), ('abcdef', 'y')",
      ...['CREATE VIRTUAL TABLE t4 USING fts5(a, b)', "INSERT INTO t4 VALUES('Abcdef', 'x'), ('abcdef', 'y')"],
    ],
    statements: [0, 1, 2, 3, 4].flatMap((i) => [
      ...['%bcd%', 'abc%', '%bc', '%b_d%', '%', '', 'Straße%', 'ABCDEF', '%x%y%'].flatMap((pattern) => [
        `SELECT rowid, a FROM t${i} WHERE a LIKE '${pattern}'`,
        `SELECT rowid FROM t${i} WHERE b LIKE '${pattern}' AND a LIKE '%c%' ORDER BY rowid DESC`,
      ]),
      ...['*bcd*', 'abc*', '*[b]cd*', '*b?d*', 'Abcdef*', '*'].map((pattern) => `SELECT rowid FROM t${i} WHERE a GLOB '${pattern}'`),
      `SELECT rowid FROM t${i} WHERE a LIKE NULL`,
      `SELECT rowid, highlight(t${i}, 0, '[', ']') FROM t${i} WHERE t${i} MATCH 'cde' AND a LIKE '%bcd%'`,
    ]),
    tables: ['t0', 't1', 't2', 't3', 't4'],
  },
  {
    name: 'texts with a locale',
    setup: [
      'CREATE VIRTUAL TABLE ft USING fts5(a, b, locale=1)',
      ...['CREATE VIRTUAL TABLE plain USING fts5(a, b)', "INSERT INTO plain VALUES('one', 'two')"],
    ],
    statements: [
      "INSERT INTO ft VALUES(fts5_locale('en_US', 'one two'), 'two'), ('three', fts5_locale('', 'one')), (NULL, NULL)",
      "SELECT rowid, fts5_get_locale(ft, 0), fts5_get_locale(ft, 1), a, b FROM ft WHERE ft MATCH 'one'",
      ...["SELECT fts5_get_locale(ft, 2) FROM ft('one')", 'SELECT fts5_get_locale(ft) FROM ft'],
      "SELECT rowid, highlight(ft, 0, '[', ']') FROM ft WHERE ft MATCH fts5_locale('en_US', 'two')",
      ...["UPDATE ft SET b = fts5_locale('fr', 'été') WHERE rowid = 1", 'DELETE FROM ft WHERE rowid = 2'],
      ...["INSERT INTO plain VALUES(fts5_locale('en_US', 'x'), 'y')", "SELECT fts5_locale(NULL, 'x'), fts5_locale('a')"],
      "SELECT a FROM plain WHERE plain MATCH fts5_locale('en', 'one')",
      command('integrity-check'),
    ],
    tables: ['ft', 'plain'],
  },
  {
    name: 'rowids and scans without a query',
    setup: [...plainTable, `INSERT INTO ft(rowid, a, b, c) VALUES ${lastRow}`],
    statements: [
      ...['', 'WHERE rowid = 1', "WHERE rowid = '2'", 'WHERE rowid = 2.5', "WHERE rowid = 'x'", 'WHERE rowid = NULL'],
      ...['WHERE rowid > 1', 'WHERE rowid >= -3 AND rowid < 2', 'WHERE rowid > 9223372036854775807', 'WHERE rowid < -3.5'],
      ...["WHERE a = 'x y z'", 'WHERE rowid <= 1 AND rowid >= 1', "WHERE b LIKE 'T%'", 'ORDER BY rowid DESC'],
      "WHERE ft MATCH 'one' AND rowid > -9223372036854775808 ORDER BY rowid DESC",
      "WHERE ft MATCH 'one OR last OR x' AND rowid < 9223372036854775807",
      ...["WHERE ft MATCH ''", 'WHERE ft MATCH NULL', "WHERE ft MATCH '   '", 'WHERE ft MATCH 5', "WHERE ft MATCH '*nope'"],
      ...["WHERE ft MATCH '*reads'", "WHERE ft MATCH '*id'", 'WHERE rank MATCH 5', "WHERE ft MATCH fts5_insttoken('one')"],
    ].map((rest) => `SELECT rowid, a, b, c FROM ft ${rest}`),
    tables: ['ft'],
  },
  {
    name: 'joins, limits, and groups',
    setup: [
      ...plainTable,
      'CREATE TABLE src(id INTEGER PRIMARY KEY, word TEXT, note)',
      "INSERT INTO src VALUES (-3, 'one', 1), (1, 'two', 2), (2, 'nope', NULL), (7, 'one OR runs', 3), (8, NULL, 4)",
      'CREATE VIRTUAL TABLE words USING fts5vocab(ft, row)',
    ],
    statements: [
      ...['LIMIT 2', 'LIMIT 1 OFFSET 1', 'ORDER BY rowid DESC LIMIT 2', 'ORDER BY rank LIMIT 1', 'ORDER BY rank, rowid LIMIT 2']
        .map((rest) => `SELECT rowid, rank FROM ft WHERE ft MATCH 'one OR two' ${rest}`),
      ...["rowid IN (1, 2, 1, 9)", "ft MATCH 'one' AND rowid IN (-3, 1)", "ft MATCH 'one' AND rowid <> 1", 'rowid BETWEEN -3 AND 1']
        .map((filter) => `SELECT rowid, a FROM ft WHERE ${filter} ORDER BY +rowid`),
      ...["rowid = 1 OR rowid = 2", "ft MATCH 'one' OR rowid = 2", "a = 'last' OR c = 5"]
        .map((filter) => `SELECT rowid, a FROM ft WHERE ${filter}`),
      ...["DISTINCT c", 'count(*)', 'min(rowid), max(rowid)', 'max(length(a)), b', "c, count(*)"]
        .map((outputs) => `SELECT ${outputs} FROM ft${outputs === 'c, count(*)' ? ' GROUP BY c' : ''}`),
      "SELECT count(*), min(rowid) FROM ft WHERE ft MATCH 'one'",
      "SELECT word, ft.rowid FROM src, ft WHERE ft MATCH 'one' AND id = ft.rowid",
      'SELECT id, ft.rowid, a FROM src JOIN ft ON ft.rowid = id ORDER BY id',
      'SELECT id, ft.rowid FROM src LEFT JOIN ft ON ft.rowid = id ORDER BY id',
      'SELECT id, ft.rowid FROM src RIGHT JOIN ft ON ft.rowid = id ORDER BY ft.rowid',
      'SELECT id, ft.rowid FROM src FULL JOIN ft ON ft.rowid = id ORDER BY id, ft.rowid',
      'SELECT id, f.rowid, f.rank FROM src JOIN ft AS f ON f.ft MATCH src.word WHERE word NOTNULL ORDER BY id, f.rowid',
      'SELECT id, f.rowid FROM src, ft(src.word) AS f WHERE word NOTNULL ORDER BY id, f.rowid',
      "SELECT id, highlight(ft, 0, '[', ']'), bm25(ft) FROM ft, src WHERE ft MATCH 'one' AND id < 2 ORDER BY id, ft.rowid",
      "SELECT x.rowid, y.rowid FROM ft AS x, ft AS y WHERE x.ft MATCH 'one' AND y.ft MATCH 'two' ORDER BY 1, 2",
      'SELECT term, doc, id FROM words, src WHERE term = word ORDER BY term, id',
      "SELECT term, ft.rowid FROM words, ft WHERE term < 'h' AND ft.ft MATCH term ORDER BY term, ft.rowid",
      "SELECT highlight(ft, 0, '[', ']') || '!' FROM ft WHERE ft MATCH 'one' ORDER BY highlight(ft, 0, '(', ')')",
      "SELECT rowid FROM ft WHERE a MATCH 'one' AND b MATCH 'two' AND length(a) > 3",
      "SELECT rowid FROM ft WHERE NOT ft MATCH 'one'",
      "SELECT rowid FROM ft WHERE ft MATCH 'one' IS NOT NULL",
      "INSERT INTO src(word, note) SELECT a, rowid FROM ft WHERE ft MATCH 'two' ORDER BY rowid",
      "UPDATE src SET note = ft.a FROM ft WHERE ft MATCH 'one' AND ft.rowid = id",
      'SELECT * FROM src',
    ],
    tables: ['ft'],
  },
  {
    name: 'the vocabulary',
    setup: [
      ...['', ', detail=column', ', detail=none', ', tokendata=1'].flatMap((detail, i) => [
        `CREATE VIRTUAL TABLE t${i} USING fts5(a, b, c, prefix=2${detail})`,
        `INSERT INTO t${i}(rowid, a, b, c) VALUES ${rows.join(', ')}`,
        ...['row', 'col', 'instance'].map((kind) => `CREATE VIRTUAL TABLE v${i}_${kind} USING fts5vocab(t${i}, ${kind})`),
      ]),
      'CREATE VIRTUAL TABLE none_there USING fts5vocab(nope, row)',
    ],
    statements: [
      ...[0, 1, 2, 3].flatMap((i) => [
        `INSERT INTO t${i}(a, b) VALUES('zebra one', 'one'), ('apple', 'zebra')`,
        `DELETE FROM t${i} WHERE rowid = 2`,
        ...['row', 'col', 'instance'].flatMap((kind) => [
          '', "WHERE term = 'one'", "WHERE term >= 'one' AND term < 'three'", "WHERE term > 'm'", 'WHERE term <= 5',
        ].map((where) => `SELECT * FROM v${i}_${kind} ${where}`)),
      ]),
      ...['SELECT * FROM none_there', 'CREATE VIRTUAL TABLE v USING fts5vocab(t0, nope)', 'CREATE VIRTUAL TABLE v USING fts5vocab(t0)'],
      ...['CREATE VIRTUAL TABLE v USING fts5vocab(main, t0, row)', 'DROP TABLE v0_row'],
    ],
    tables: ['t0', 't1', 't2', 't3'],
  },
];

export const fts5StatementCases = createTopicCases({
  subject: 'fts5',
  firstSeed: 93000,
  topics: topics,
  check: (bench, { tables, statements, setup }, { encoding }) =>
    compareSearches(bench, { encoding: encoding, tables: tables, statements: statements, setup: setup }),
});
