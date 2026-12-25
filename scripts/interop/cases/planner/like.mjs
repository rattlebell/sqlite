import { createPlannerCases } from '../../planner/sessions.mjs';
import { encodeStatement, encodeStatements } from '../../syntax/questions.mjs';

// LIKE and GLOB with a fixed beginning, which an index serves by two bounds: once for the texts between them, and once
// for the BLOBs.

const words = [
  "'abc'", "'ABC'", "'aBcD'", "'abd'", "'ab'", "'a'", "'b'", "'ab%c'", "'ab_c'", "'@x'", "'@X'", "'`'", "'A'", "'Az'",
  "'aé'", "'aÉ'", "'é'", "'éa'", "'߿a'", "'ࠀ'", "'퟿a'", "'�a'", "'𐀀a'", "'a\u007fb'", "'a\u0080b'",
  "'12'", "'12.5'", "'-1'", "'1e5'", "'inf'", "'Infx'", "'-inf'", "'.5'", "'+1'", "' 1'", "'a\\b'", "'a\\%b'", "'[a]b'",
  '12', '125', '12.5', '-1', '-7', '0', '1e5', '9e999', '-9e999', '1.5e300', 'NULL', "''", "x''", "x'616263'",
  "x'414243'", "x'616264'", "x'6162'", "x'4062'", "x'61006200'", "x'00610062'", "x'00410042'", "x'3132'", "x'ff'",
];

const setUp = (extraRows) => [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, n TEXT COLLATE NOCASE, b TEXT, x COLLATE NOCASE, y, i INTEGER)',
  'CREATE INDEX tn ON t(n)',
  'CREATE INDEX tb ON t(b)',
  'CREATE INDEX tx ON t(x DESC)',
  'CREATE INDEX ty ON t(y, i)',
  'CREATE INDEX ti ON t(i COLLATE NOCASE)',
  'CREATE INDEX tl ON t(lower(b))',
  'CREATE INDEX tc ON t(y || b COLLATE NOCASE)',
  'CREATE INDEX tin ON t(i % 3, n)',
  'CREATE TABLE k(n TEXT COLLATE NOCASE, i, v, PRIMARY KEY (n DESC, i)) WITHOUT ROWID',
  ...words.map((word, i) => encodeStatement(`INSERT INTO t SELECT ${i}, w, w, w, w, w FROM (SELECT ${word} AS w)`)),
  `INSERT INTO t(n, b, x, y, i) SELECT n || a, b || a, x || a, y || a, a FROM t, (VALUES (1), (2)) ${extraRows}`,
  'INSERT OR IGNORE INTO k SELECT n, a % 5, a FROM t WHERE n IS NOT NULL',
];

const patterns = [
  "'abc%'", "'ABC%'", "'ab%'", "'aB%'", "'a%'", "'%'", "'%a'", "'_a%'", "'ab_%'", "'ab%c'", "'ab%%'", "'abc'", "''",
  "'@%'", "'a@%'", "'é%'", "'aé%'", "'aÉ%'", "'߿%'", "'a߿%'", "'a퟿%'", "'a�%'", "'𐀀%'", "'a\u007f%'", "'a\u0080%'",
  "'1%'", "'12%'", "'12'", "'-%'", "'-i%'", "'-I%'", "'i%'", "'in%'", "'inf%'", "'infx%'", "'+inf%'", "'+%'", "'.%'",
  "'.5%'", "'/%'", "' %'", "'e%'", "'9%'", "':%'", "'1a%'", "'1e%'", "'h%'", "'I_%'", "'a\\%'", '12', '12.5',
  "x'616225'", 'NULL', "'ab%' COLLATE BINARY", "'a' || 'b%'", '\'ab%\' COLLATE rtrim',
];

const columns = ['n', 'b', 'x', 'y', 'i', 'a'];

const likes = columns.flatMap((column) =>
  patterns.map((pattern) => `SELECT a, ${column} FROM t WHERE ${column} LIKE ${pattern}`));

const globs = columns.flatMap((column) =>
  patterns.map((pattern) =>
    `SELECT a, ${column} FROM t WHERE ${column} GLOB ${pattern.replaceAll('%', '*').replaceAll('_', '?')}`));

const further = [
  'SELECT a FROM t WHERE n LIKE \'a%\' ORDER BY n',
  'SELECT a FROM t WHERE n LIKE \'a%\' ORDER BY n DESC',
  'SELECT a FROM t WHERE x LIKE \'a%\' ORDER BY x',
  'SELECT a FROM t WHERE x LIKE \'a%\' ORDER BY x DESC',
  'SELECT a FROM t WHERE b GLOB \'a*\' ORDER BY b DESC',
  'SELECT n FROM t WHERE n LIKE \'a%\' LIMIT 3',
  'SELECT n FROM t WHERE n LIKE \'ab%\' AND n > \'abc\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' AND n < \'abc\'',
  'SELECT n FROM t WHERE n > \'abc\' AND n LIKE \'ab%\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' AND n LIKE \'abc%\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' AND n = \'ABC\'',
  'SELECT n FROM t WHERE n NOT LIKE \'ab%\'',
  'SELECT n FROM t WHERE NOT n LIKE \'ab%\'',
  'SELECT n FROM t WHERE like(\'ab%\', n)',
  'SELECT n FROM t WHERE like(\'ab%\', n) ORDER BY a',
  'SELECT n FROM t WHERE n LIKE \'ab%\' ORDER BY a',
  'SELECT b FROM t WHERE glob(\'ab*\', b)',
  'SELECT n FROM t WHERE (n COLLATE BINARY) LIKE \'ab%\'',
  'SELECT b FROM t WHERE (b COLLATE NOCASE) LIKE \'ab%\'',
  'SELECT b FROM t WHERE +b GLOB \'ab*\'',
  'SELECT b FROM t WHERE lower(b) GLOB \'ab*\'',
  'SELECT b FROM t WHERE lower(b) LIKE \'ab%\'',
  'SELECT a FROM t WHERE y || b LIKE \'abca%\'',
  'SELECT a FROM t WHERE y || b LIKE \'12%\'',
  'SELECT a FROM t WHERE i % 3 = 1 AND n LIKE \'a%\'',
  'SELECT a FROM t WHERE i % 3 IN (0, 1, 2) AND n LIKE \'a%\'',
  'SELECT a FROM t WHERE i % 3 IN (0, 1, 2) AND n LIKE \'ab%\' ORDER BY i % 3 DESC, n DESC',
  'SELECT a FROM t WHERE i % 3 IS NULL AND n LIKE \'ab_%\'',
  'SELECT n, i, v FROM k WHERE n LIKE \'ab%\'',
  'SELECT n, i, v FROM k WHERE n LIKE \'ab%\' ORDER BY n, i DESC',
  'SELECT n, i, v FROM k WHERE n LIKE \'ab%\' AND v > 9',
  'SELECT n FROM t WHERE n LIKE \'a\\%%\' ESCAPE \'\\\'',
  'SELECT n FROM t WHERE n LIKE \'\\ab%\' ESCAPE \'\\\'',
  'SELECT n FROM t WHERE n LIKE \'\\%\' ESCAPE \'\\\'',
  'SELECT n FROM t WHERE n LIKE \'\\\' ESCAPE \'\\\'',
  'SELECT n FROM t WHERE n LIKE \'ab\\\' ESCAPE \'\\\'',
  'SELECT n FROM t WHERE n LIKE \'xabx%\' ESCAPE \'x\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' ESCAPE \'%\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' ESCAPE \'_\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' ESCAPE \'xy\'',
  'SELECT n FROM t WHERE n LIKE \'ab%\' ESCAPE 1',
  'SELECT n FROM t WHERE n LIKE \'ab%\' ESCAPE NULL',
  'SELECT y FROM t WHERE y LIKE \'1x2%\' ESCAPE \'x\'',
  'SELECT y FROM t WHERE y LIKE \'1x2\' ESCAPE \'x\'',
  'SELECT n FROM t WHERE likely(n LIKE \'ab%\')',
  'SELECT n FROM t WHERE unlikely(n LIKE \'ab_%\') AND i > 3',
  'SELECT s.a, t.a FROM t AS s JOIN t ON t.n LIKE \'ab%\' AND t.i = s.i',
  'SELECT s.a, t.a FROM t AS s LEFT JOIN t ON t.n LIKE \'ab%\' AND t.i = s.a WHERE s.a < 40',
  'SELECT s.a, t.a FROM t AS s LEFT JOIN t ON t.n LIKE \'abq%\' WHERE s.a < 4',
  'SELECT s.a, t.a FROM t AS s LEFT JOIN t ON t.i = s.a WHERE s.a < 40 AND t.n LIKE \'ab%\'',
  'SELECT s.a, t.a FROM t AS s LEFT JOIN t ON t.n LIKE \'ab%\' WHERE s.a < 3 AND t.n LIKE \'abc%\'',
  'SELECT s.a, t.a FROM t AS s, t WHERE s.n = t.n AND t.n LIKE \'ab%\'',
  'SELECT s.a, t.a FROM t AS s, t WHERE s.n = t.n AND t.n LIKE \'ab_%\' AND s.a <> t.a',
  'SELECT s.a, t.a FROM t AS s, t WHERE t.n LIKE s.n AND s.a < 5',
  'SELECT a FROM t WHERE n LIKE \'ab%\' OR a = 3',
  'UPDATE t SET i = i + 1 WHERE n LIKE \'ab%\'',
  'UPDATE t SET n = \'ab\' || a WHERE n LIKE \'ab%\' AND a > 60',
  'DELETE FROM t WHERE x LIKE \'ab%\' AND a > 60',
  'DELETE FROM k WHERE n LIKE \'ab%\' AND i = 1',
  `SELECT a FROM t WHERE n LIKE '${'ab'.repeat(30000)}%'`,
  `SELECT a FROM t WHERE n LIKE '${'ab'.repeat(30000)}_%'`,
  // How long a pattern is decides which table comes first.
  'SELECT s.a, t.a FROM t, t AS s WHERE s.y GLOB \'[a-c]*\' AND t.y GLOB \'*\'',
  'SELECT s.a, t.a FROM t, t AS s WHERE s.y GLOB \'[]a-c]*\' AND t.y GLOB \'?*\'',
  'SELECT s.a, t.a FROM t, t AS s WHERE s.y GLOB \'*[a\' AND t.y GLOB \'*\'',
];

// A pattern so long that the 16 bits of the estimate overflow. Each comparison reads it whole, so the rows are few.
const longPatternSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, y, i INTEGER)',
  'CREATE INDEX ty ON t(y, i)',
  "INSERT INTO t VALUES (1, 'abc', 1), (2, 'aa', 2), (3, NULL, 3), (4, 12, 4), (5, x'6161', 5)",
];

const longPatternStatements = [
  `SELECT s.a, t.a FROM t, t AS s WHERE s.y LIKE '%${'a'.repeat(20000)}' AND t.y LIKE '%'`,
  `SELECT s.a, t.a FROM t AS s, t WHERE s.y LIKE '%${'a'.repeat(20000)}' AND t.y LIKE '%'`,
];

const parameterStatements = [
  ['SELECT a, n FROM t WHERE n LIKE ?', ["'ab%'"]],
  ['SELECT a, n FROM t WHERE n LIKE ?', ["'%ab'"]],
  ['SELECT a, n FROM t WHERE n LIKE ?', ['12']],
  ['SELECT a, n FROM t WHERE n LIKE ?', ['NULL']],
  ['SELECT a, n FROM t WHERE n LIKE ?', ["x'616225'"]],
  ['SELECT a, n FROM t WHERE n LIKE ?', ["'aé%'"]],
  ['SELECT a, n FROM t WHERE n LIKE ? COLLATE rtrim', ["'ab%'"]],
  ['SELECT a, b FROM t WHERE b GLOB ?2', ["'%ab'", "'ab*'"]],
  ['SELECT a, n FROM t WHERE n LIKE ?1 AND i > ?2', ["'ab%'", '1']],
  ['SELECT a, n FROM t WHERE n LIKE ?1 ESCAPE ?2', ["'ab%'", "'x'"]],
  ["SELECT a, n FROM t WHERE n LIKE ?1 ESCAPE 'x'", ["'xab%'"]],
  ['SELECT a, n FROM t WHERE n LIKE ?1 || ?2', ["'ab'", "'%'"]],
  ['SELECT a FROM t WHERE i = ? ORDER BY n', ['1']],
  ['SELECT s.a, t.a FROM t AS s, t WHERE s.y = ?1 AND t.y = ?2 AND s.a < t.a', ['1', '12']],
  ['SELECT s.a, t.a FROM t AS s, t WHERE s.y = ?1 AND t.y = ?2 AND s.a < t.a', ['-1', '12']],
  ['SELECT a FROM t ORDER BY n LIMIT ?', ['3']],
  ['SELECT a FROM t WHERE i > 5 ORDER BY n LIMIT ?', ['1']],
  ['SELECT a FROM t WHERE i > 5 ORDER BY n LIMIT ?', ['1000000']],
  ['DELETE FROM t WHERE n LIKE ?', ["'ab%'"]],
];

// Each value beside the filter of a partial index. Only the same value of the same type lets the index serve.
const partialSetup = [
  'CREATE TABLE p(a INTEGER PRIMARY KEY, b, c, d)',
  "CREATE INDEX p1 ON p(c) WHERE b = 5",
  "CREATE INDEX p2 ON p(d) WHERE b = 'x' AND c > -1",
  'CREATE INDEX p3 ON p(d, b) WHERE b > 1.5 OR c + 2 = 9',
  'CREATE INDEX p4 ON p(d, c) WHERE b + 0.0 BETWEEN 3 AND 4',
  "CREATE INDEX p5 ON p(c, d) WHERE b IN (7, x'78')",
  'CREATE INDEX p6 ON p(c, b) WHERE abs(b + 1) = 3',
  'CREATE TABLE u(a, b, k INTEGER PRIMARY KEY)',
  'CREATE INDEX u1 ON u(b) WHERE a = 1 COLLATE nocase',
  'CREATE INDEX u2 ON u(b DESC, a) WHERE CASE a + 1 WHEN 2 THEN 1 END',
  'INSERT INTO u VALUES (1, -1, 1), (1, -2, 2), (2, -3, 3), (NULL, -4, 4), (1, -5, 5), (1, 6, 6)',
  "INSERT INTO p VALUES (1, 5, 1, 1), (2, 5.0, 1, 1), (3, '5', 1, 1), (4, 'x', 2, 1), (5, 2, 7, 1), (6, 3, 7, 1)",
  "INSERT INTO p VALUES (7, 7, 1, 2), (8, x'78', 1, 2), (9, 0, 1, 1), (10, -4, 1, 1)",
];

const boundValues = ['5', '5.0', "'5'", "'x'", "x'78'", '-1', '1.5', '1', '2', '9', '3', '0', '0.0', 'NULL', '7'];

const partialStatements = boundValues.flatMap((value) => [
  ['SELECT a FROM p WHERE b = ? AND c = 1', [value]],
  ['SELECT a FROM p WHERE ? = b AND c = 1', [value]],
  ['SELECT a FROM p WHERE b = ?1 AND c > ?2 AND d = 1', [value, '-1']],
  ["SELECT a FROM p WHERE b = 'x' AND c > ? AND d = 1", [value]],
  ['SELECT a FROM p WHERE b > ? AND d = 1', [value]],
  ['SELECT a FROM p WHERE c + ? = 9 AND d = 1', [value]],
  ['SELECT a FROM p WHERE b + ? BETWEEN 3 AND 4 AND d = 1', [value]],
  ['SELECT a FROM p WHERE b + 0.0 BETWEEN ? AND 4 AND d = 1', [value]],
  ["SELECT a FROM p WHERE b IN (?, x'78') AND c = 1", [value]],
  ['SELECT a FROM p WHERE abs(b + ?) = 3 AND c = 1', [value]],
  ['SELECT a FROM p WHERE abs(b + 1) = ? AND c = 1', [value]],
  ['SELECT a FROM p WHERE iif(b = ?, 1) AND c = 1', [value]],
  ['SELECT k FROM u WHERE a = ? COLLATE nocase AND b < 0', [value]],
  ['SELECT k FROM u WHERE a = ? COLLATE rtrim AND b < 0', [value]],
  ['SELECT k FROM u WHERE CASE a + ? WHEN 2 THEN 1 END AND b < 0', [value]],
  ['SELECT k FROM u WHERE CASE a + 1 WHEN ? THEN 1 END AND b < 0', [value]],
  ['SELECT k FROM u WHERE CASE a + 1 WHEN 2 THEN ? END AND b < 0', [value]],
]);

// A full sorter ends the first pass over the entries for one row of `s`, and the next row of `s` has none.
const twoPassSetup = [
  'CREATE TABLE s(x INT)',
  'INSERT INTO s VALUES (1), (NULL), (2), (3)',
  'CREATE TABLE t(k INT, n TEXT COLLATE NOCASE)',
  'CREATE INDEX tkn ON t(k, n)',
  "INSERT INTO t VALUES (1, 'aba'), (1, 'abb'), (1, 'abc'), (NULL, x'616263'), (2, x'6162'), (2, 'ABD')",
  'CREATE TABLE u(k INT, n INT)',
  'CREATE INDEX ukn ON u(k, n)',
  'INSERT INTO u VALUES (1, 1), (1, 2), (1, 3), (NULL, NULL), (2, NULL), (2, 5)',
];

const twoPassStatements = [1, 2, 3, 4, 9].flatMap((limit) => ['ASC', 'DESC'].flatMap((direction) => [
  `SELECT s.rowid, t.rowid FROM s LEFT JOIN t ON t.k = s.x AND t.n LIKE 'ab%' ORDER BY t.k ${direction} LIMIT ${limit}`,
  `SELECT s.rowid, u.rowid FROM s LEFT JOIN u ON u.k = s.x ORDER BY u.k, u.n ${direction} NULLS LAST LIMIT ${limit}`,
  `SELECT s.rowid, u.rowid FROM s LEFT JOIN u ON u.k = s.x ORDER BY u.k, u.n ${direction} NULLS FIRST LIMIT ${limit}`,
]));

const withParameters = (statements) =>
  statements.map(([sql, parameters]) => ({ sql: encodeStatement(sql), parameters: encodeStatements(parameters) }));

export const plannerLikeCases = createPlannerCases(89000, [
  { name: 'a LIKE with each beginning', setup: setUp(''), statements: encodeStatements(likes) },
  { name: 'a GLOB with each beginning', setup: setUp(''), statements: encodeStatements(globs) },
  { name: 'a LIKE beside other conditions', setup: setUp(''), statements: further },
  { name: 'a LIKE with a pattern of 20000 characters', setup: longPatternSetup, statements: longPatternStatements },
  { name: 'a LEFT JOIN over entries in two passes', setup: twoPassSetup, statements: twoPassStatements },
  {
    name: 'a LIKE that counts the case',
    setup: setUp(''),
    statements: encodeStatements(['PRAGMA case_sensitive_like = ON', ...likes, ...further]),
  },
  {
    name: 'a plan that rests on the value of a parameter',
    setup: setUp('ORDER BY a'),
    statements: withParameters(parameterStatements),
  },
  {
    name: 'a plan that rests on a parameter beside a partial index',
    setup: partialSetup,
    statements: withParameters(partialStatements),
  },
]);
