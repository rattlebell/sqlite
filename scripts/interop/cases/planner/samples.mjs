import { createPlannerCases, openSamplingSession } from '../../planner/sessions.mjs';
import { createChain, fillByPlace } from '../../planner/sql-parts.mjs';

// The plans that go by the samples of sqlite_stat4, held to the sqlite3 whose ANALYZE writes them. As a rule two trees
// can serve a statement, and which one does depends on how often the values stand in the sampled one.

const combine = (lefts, rights, write) => lefts.flatMap((left) => rights.map((right) => write(left, right)));

// Most rows have the value 0 in b, and few each other one. In c every value is as frequent as the others, in d few are
// alike, and e is NULL, a BLOB, a real, or a text by turns.
const skewedSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c INT, d INT, e, f)',
  fillByPlace('t', 1200, (i) => [
    i,
    i % 4 === 0 ? i % 97 : 0,
    i % 12,
    i * 7 % 1200,
    ['NULL', `x'${(i % 40 + 16).toString(16)}'`, `${i % 30}.5`, `'e${i % 60}'`, 'NULL', 'NULL'][i % 6],
    i % 3,
  ]),
  'CREATE INDEX tb ON t(b)',
  'CREATE INDEX tc ON t(c)',
  'CREATE INDEX td ON t(d)',
  'CREATE INDEX te ON t(e DESC)',
  'ANALYZE',
];

const wholeNumbers = [
  '0', '1', '5', '40', '96', '97', '-1', '500', '1000', "'0'", "'40'", '40.0', '40.5', "'x'", 'NULL',
];

const equalities = [
  ...combine(wholeNumbers, wholeNumbers.slice(0, 5), (b, c) => `SELECT a FROM t WHERE b = ${b} AND c = ${c}`),
  ...wholeNumbers.flatMap((value) => [
    `SELECT a FROM t WHERE b = ${value}`,
    `SELECT a FROM t WHERE b IS ${value} AND c = 3`,
    `SELECT a FROM t WHERE b = -(${value}) AND c = 3`,
    `SELECT a FROM t WHERE b = +${value} AND d < 90`,
    `SELECT a FROM t WHERE ${value} = b ORDER BY d`,
    `SELECT a FROM t WHERE b = ${value} ORDER BY d LIMIT 3`,
    `SELECT a FROM t WHERE b = CAST(${value} AS TEXT) AND c = 3`,
    `SELECT a FROM t WHERE b = CAST(${value} AS INT) AND c = 3`,
    `SELECT b, count(*) FROM t WHERE b = ${value} AND f = 1 GROUP BY c`,
    `SELECT a FROM t WHERE unlikely(b = ${value}) AND c = 3`,
    `SELECT a FROM t WHERE b = ${value} COLLATE NOCASE AND c = 3`,
  ]),
  'SELECT a FROM t WHERE b = 9223372036854775808 AND c = 1',
  'SELECT a FROM t WHERE b = -9223372036854775808 AND c = 1',
  'SELECT a FROM t WHERE b = TRUE AND c = 1',
  'SELECT a FROM t WHERE b = c AND c = 1',
  'SELECT a FROM t WHERE b = 0 AND b = 5 AND c = 1',
];

const lists = [
  '(0)', '(0, 1)', '(1, 5)', '(0, 1, 5, 40)', '(NULL, 5)', '(1, 2, 3, 5, 6, 7, 8, 9, 10, 11)', "('0', 'x')", '(1, c)',
  '()',
];

const listSearches = lists.flatMap((list) => [
  `SELECT a FROM t WHERE b IN ${list}`,
  `SELECT a FROM t WHERE b IN ${list} AND c = 3`,
  `SELECT a FROM t WHERE b IN ${list} AND d < 100`,
  `SELECT a FROM t WHERE c IN ${list} AND b = 0`,
  `SELECT a FROM t WHERE c IN ${list} AND b = 5 ORDER BY d`,
]);

const bounds = ['-5', '0', '1', '48', '95', '99', '300', '1100', '1300', "'5'", "'x'", "x'01'", 'NULL', '0.5', '5 + 1'];

const ranges = [
  ...combine(['b', 'c', 'd'], bounds, (column, bound) => ['<', '<=', '>', '>='].flatMap((operator) => [
    `SELECT a FROM t WHERE ${column} ${operator} ${bound} AND f = 1`,
    `SELECT a FROM t WHERE ${column} ${operator} ${bound} AND e = 'e3'`,
    `SELECT a FROM t WHERE ${column} ${operator} ${bound} ORDER BY e`,
  ])).flat(),
  ...combine(bounds, bounds, (low, high) => [
    `SELECT a FROM t WHERE d BETWEEN ${low} AND ${high} AND c = 5`,
    `SELECT a FROM t WHERE b > ${low} AND b < ${high} AND d > 700`,
  ]).flat(),
  'SELECT a FROM t WHERE a > 900 AND b > 3',
  'SELECT a FROM t WHERE a < 900 AND b > 3',
  'SELECT a FROM t WHERE (b, c) > (3, 4) AND d > 600',
  'SELECT a FROM t WHERE (b, a) <= (0, 40) AND d > 600',
  'SELECT a FROM t WHERE b > likely(3) AND d > 600',
  'SELECT a FROM t WHERE likelihood(b > 3, 0.01) AND d > 600',
];

const mixedValues = ['NULL', "x'12'", "x''", "x'ff'", '3.5', '12', "'e3'", "'e59'", "''", "'E3'", '-1e999', '1e999'];

const mixedSearches = [
  ...mixedValues.flatMap((value) => [
    `SELECT a FROM t WHERE e = ${value} AND c = 3`,
    `SELECT a FROM t WHERE e IS ${value} AND c = 3`,
    ...['<', '<=', '>', '>='].map((operator) => `SELECT a FROM t WHERE e ${operator} ${value} AND c = 3`),
    `SELECT a FROM t WHERE e > ${value} AND e < 'e4' AND b = 5`,
    `SELECT a FROM t WHERE e IN (${value}, 'e3', 4.5) AND c = 3`,
  ]),
  'SELECT a FROM t WHERE e IS NULL',
  'SELECT a FROM t WHERE e IS NOT NULL',
  'SELECT a FROM t WHERE e IS NULL AND b = 0',
  'SELECT a FROM t WHERE e IS NOT NULL AND c = 3',
  'SELECT a FROM t WHERE e IS NULL AND d < 300',
];

const words = ['abc', 'ABC', 'Abc', 'abc ', 'abc  ', 'b', 'B', 'aBx', '', 'zz', 'é'];

// Each index has another collation, and a comparison that names none takes that of the column.
const collationSetup = [
  'CREATE TABLE w(a INTEGER PRIMARY KEY, n TEXT COLLATE NOCASE, r TEXT COLLATE RTRIM, b TEXT, i INTEGER, x)',
  `INSERT INTO w WITH RECURSIVE m(k) AS (VALUES (0) UNION ALL SELECT k + 1 FROM m WHERE k < 899),
    u(k, v) AS (SELECT k, CASE WHEN k % 5 < 3 THEN 'abc' WHEN k % 5 > 3 THEN 'w' || k ELSE CASE k % 7
      ${words.slice(1, 8).map((word, i) => `WHEN ${i} THEN '${word}'`).join(' ')} END END FROM m)
    SELECT k, v, v, v, k % 10, k % 90 FROM u`,
  'CREATE INDEX wn ON w(n)',
  'CREATE INDEX wr ON w(r)',
  'CREATE INDEX wb ON w(b)',
  'CREATE INDEX wbn ON w(b COLLATE NOCASE)',
  'CREATE INDEX wi ON w(i)',
  'CREATE INDEX wx ON w(x)',
  'ANALYZE',
];

const collatedSearches = words.flatMap((word) => [
  ...['n', 'r', 'b'].flatMap((column) => [
    `SELECT a FROM w WHERE ${column} = '${word}' AND i = 3`,
    `SELECT a FROM w WHERE ${column} > '${word}' AND i = 3`,
    `SELECT a FROM w WHERE ${column} <= '${word}' AND x = 3`,
  ]),
  `SELECT a FROM w WHERE b = '${word}' COLLATE NOCASE AND i = 3`,
  `SELECT a FROM w WHERE b COLLATE NOCASE < '${word}' AND i = 3`,
  `SELECT a FROM w WHERE n = '${word}' COLLATE BINARY AND i = 3`,
  `SELECT a FROM w WHERE x = '${word}' AND i = 3`,
]);

const likeSearches = ['abc%', 'ABC%', 'ab%', 'b%', 'w%', 'w1%', 'zz%', '%', 'abc', '_b%'].flatMap((pattern) => [
  `SELECT a FROM w WHERE n LIKE '${pattern}' AND i = 3`,
  `SELECT a FROM w WHERE n LIKE '${pattern}' AND x < 9`,
  `SELECT a FROM w WHERE b GLOB '${pattern.replace('%', '*')}' AND i = 3`,
  `SELECT a FROM w WHERE n LIKE '${pattern}' AND r = 'abc'`,
]);

// Two columns are skewed together, and the first one of tpqr has few values, for a search without it.
const laterSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, p INT, q INT, r TEXT, s INT)',
  fillByPlace('t', 2000, (i) => [i, i % 2, i % 5 === 0 ? i % 131 : 7, `'${i % 3 === 0 ? 'x' : `r${i % 80}`}'`, i % 45]),
  'CREATE INDEX tpqr ON t(p, q, r)',
  'CREATE INDEX trq ON t(r DESC, q)',
  'CREATE INDEX ts ON t(s)',
  'ANALYZE',
];

const laterValues = ['7', '10', '130', '200', "'7'", 'NULL'];

const laterSearches = [
  ...combine(['0', '1', '2', 'NULL'], laterValues, (p, q) => [
    `SELECT a FROM t WHERE p = ${p} AND q = ${q}`,
    `SELECT a FROM t WHERE p = ${p} AND q = ${q} AND s = 3`,
    `SELECT a FROM t WHERE p = ${p} AND q = ${q} AND r = 'x' AND s = 3`,
    `SELECT a FROM t WHERE p = ${p} AND q > ${q} AND s = 3`,
    `SELECT a FROM t WHERE p = ${p} AND q = ${q} AND r > 'r7' AND s = 3`,
    `SELECT a FROM t WHERE p IN (${p}, 1) AND q = ${q} AND s = 3`,
    `SELECT a FROM t WHERE p = ${p} AND q IN (${q}, 9) AND s < 3`,
    `SELECT a FROM t WHERE p = s AND q = ${q} AND r = 'x'`,
  ]).flat(),
  ...laterValues.flatMap((q) => [
    `SELECT a FROM t WHERE q = ${q}`,
    `SELECT a FROM t WHERE q < ${q}`,
    `SELECT a FROM t WHERE q > ${q} AND q < 129`,
    `SELECT a FROM t WHERE q > ${q} AND s = 3`,
    `SELECT a FROM t WHERE r = 'x' AND q = ${q} AND s = 3`,
    `SELECT a FROM t WHERE r = 'r50' AND q < ${q} AND s = 3`,
    `SELECT a FROM t WHERE r > 'r5' AND q = ${q}`,
  ]),
  'SELECT a FROM t WHERE (p, q) = (1, 7) AND s = 3',
  'SELECT a FROM t WHERE (p, q) > (1, 7) AND s = 3',
  'SELECT a FROM t WHERE p = 1 AND (q, r) < (7, \'x\') AND s = 3',
  'SELECT p, q, count(*) FROM t WHERE p = 1 GROUP BY q',
  'SELECT DISTINCT q FROM t WHERE p = 1 AND q > 7 ORDER BY r',
];

const chosenSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c TEXT, d INT, e INT)',
  fillByPlace('t', 1500, (i) => [i, i % 3 === 0 ? i % 200 : 1, `'${i % 4 === 0 ? 'k' : `K${i % 60}`}'`, i % 25, i % 2]),
  'CREATE INDEX t1 ON t(b) WHERE d > 5',
  'CREATE INDEX t2 ON t(b, d) WHERE e = 1',
  'CREATE INDEX t3 ON t(lower(c), b)',
  'CREATE INDEX t4 ON t(b + d)',
  'CREATE INDEX t5 ON t(d)',
  'CREATE INDEX t6 ON t(c) WHERE c IS NOT NULL',
  'ANALYZE',
];

const chosenSearches = ['1', '3', '150', '300', "'1'", 'NULL'].flatMap((value) => [
  `SELECT a FROM t WHERE b = ${value} AND d > 5`,
  `SELECT a FROM t WHERE b = ${value} AND d > 5 AND e = 1`,
  `SELECT a FROM t WHERE b = ${value} AND d = 9 AND e = 1`,
  `SELECT a FROM t WHERE b > ${value} AND d = 9 AND e = 1`,
  `SELECT a FROM t WHERE lower(c) = 'k' AND b = ${value} AND d = 3`,
  `SELECT a FROM t WHERE lower(c) = 'k9' AND b > ${value} AND d = 3`,
  `SELECT a FROM t WHERE lower(c) > 'k' || ${value} AND d = 3`,
  `SELECT a FROM t WHERE b + d = ${value} AND d = 3`,
  `SELECT a FROM t WHERE b + d < ${value} AND d = 3`,
  `SELECT a FROM t WHERE c = 'k' AND d = 3 AND b <> ${value}`,
  `SELECT a FROM t WHERE c = 'K3' AND d = 3 AND b <> ${value}`,
]);

const keySetup = [
  'CREATE TABLE k(p TEXT, q INT, r INT, v, PRIMARY KEY (p, q DESC)) WITHOUT ROWID',
  fillByPlace('k', 1200, (i) => [`'${i % 3 === 0 ? `p${i % 50}` : 'p'}'`, i, i % 5 === 0 ? i % 60 : 2, i % 70]),
  'CREATE INDEX kr ON k(r)',
  'CREATE INDEX kvr ON k(v, r)',
  'CREATE UNIQUE INDEX kq ON k(q)',
  'ANALYZE',
];

const keySearches = ["'p'", "'p3'", "'p48'", "'q'", 'NULL', '5'].flatMap((value) => [
  `SELECT q FROM k WHERE p = ${value} AND v = 3`,
  `SELECT q FROM k WHERE p = ${value} AND r = 2`,
  `SELECT q FROM k WHERE p = ${value} AND q > 600 AND r = 2`,
  `SELECT q FROM k WHERE p > ${value} AND r = 5`,
  `SELECT q FROM k WHERE p <= ${value} AND r = 2 AND v < 60`,
  `SELECT q FROM k WHERE p = ${value} AND q < 20 AND v = 3`,
  `SELECT v FROM k WHERE r = 2 AND p = ${value} AND q = 4`,
  `SELECT v FROM k WHERE r = 35 AND p IN (${value}, 'p1')`,
  `SELECT q FROM k WHERE q > 1100 AND p = ${value}`,
]);

const parameterStatements = ['0', '5', '40', '2000', "'5'", "'x'", '5.0', "x'05'", 'NULL'].flatMap((value) => [
  { sql: 'SELECT a FROM t WHERE b = ? AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b = ?1 AND c = ?2', parameters: [value, '3'] },
  { sql: 'SELECT a FROM t WHERE b = +?1 AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b = -?1 AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b = CAST(?1 AS INT) AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b = ?1 COLLATE NOCASE AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b = ?1 + 0 AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE d > ?1 AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE d > ?1 AND d < ?2 AND c = 3', parameters: [value, '60'] },
  { sql: 'SELECT a FROM t WHERE d BETWEEN ?1 AND ?1 + 9 AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b IN (?1, ?2) AND c = 3', parameters: [value, '1'] },
  { sql: 'SELECT a FROM t WHERE e >= ?1 AND c = 3', parameters: [value] },
  { sql: 'SELECT a FROM t WHERE b IS ?1 AND c = 3', parameters: [value] },
]);

const joinSetup = [
  ...skewedSetup.slice(0, -1),
  'CREATE TABLE u(k INTEGER PRIMARY KEY, b INT, w INT)',
  fillByPlace('u', 300, (i) => [i, i % 10 === 0 ? i % 97 : 0, i % 6]),
  'CREATE INDEX ub ON u(b)',
  'CREATE INDEX uw ON u(w)',
  'CREATE TABLE plain(b INT, z INT)',
  fillByPlace('plain', 20, (i) => [i, i % 4]),
  'ANALYZE',
];

const joinSearches = ['0', '10', '96', '500'].flatMap((value) => [
  `SELECT count(*) FROM t, u WHERE t.b = u.b AND t.b = ${value} AND u.w = 3`,
  `SELECT t.a, u.k FROM t JOIN u ON t.d = u.k WHERE t.b = ${value} AND u.b = 0`,
  `SELECT t.a, u.k FROM t JOIN u ON t.d = u.k WHERE t.b = 0 AND u.b = ${value}`,
  `SELECT t.a, u.k FROM u JOIN t ON t.a = u.k AND t.c = u.w WHERE u.b = ${value}`,
  `SELECT t.a, u.k FROM u LEFT JOIN t ON t.a = u.k AND t.b = ${value} WHERE u.w = 1`,
  `SELECT t.a, u.k FROM t LEFT JOIN u ON t.d = u.k AND u.b > ${value} WHERE t.b > ${value}`,
  `SELECT t.a, plain.z FROM plain JOIN t ON t.b = plain.b WHERE t.d < ${value}`,
  `SELECT t.a, plain.z FROM t, plain, u WHERE t.c = plain.z AND u.k = t.a AND t.b = ${value} AND u.b < 5`,
  `SELECT x.a, y.a FROM t AS x, t AS y WHERE x.b = ${value} AND y.b = 5 AND x.c = y.c AND y.d > 100`,
]);

// A virtual table has neither samples nor figures. Where the value 0 shows a guess about t to be wrong, its module is
// asked a second time.
const besideVirtualTables = ['0', '4', '40', '500'].flatMap((value) => [
  `SELECT a, value FROM t, json_each('[0,3,40]') WHERE b = ${value} AND c = value`,
  `SELECT a, value FROM json_each('[0,3,40]') CROSS JOIN t WHERE b = ${value} AND d = value`,
  `SELECT a, value FROM t LEFT JOIN json_each(json_array(c, d)) ON value > 3 WHERE b = ${value} AND c = 4`,
  `SELECT a, value FROM json_tree('[[0,3],40]') LEFT JOIN t ON b = ${value} AND d = value`,
  `SELECT a, value FROM t, json_each WHERE json IN ('[3]', '[4]') AND b = ${value} AND c = value ORDER BY d`,
  `SELECT a, value FROM t, json_each(json_array(b, c)) WHERE (b = ${value} OR d = value) AND c = 3 ORDER BY a, id`,
]);

const alternatives = ['0', '4', '40', '500', 'NULL'].flatMap((value) => [
  `SELECT a FROM t WHERE b = ${value} OR c = 3`,
  `SELECT a FROM t WHERE b = ${value} OR d = 9`,
  `SELECT a FROM t WHERE (b = ${value} AND c = 3) OR d < 9`,
  `SELECT a FROM t WHERE (b = ${value} OR b = 5) AND c = 3`,
  `SELECT a FROM t WHERE (d > 1190 OR b = ${value}) AND e = 'e3'`,
  `SELECT a FROM t WHERE d < 40 AND (c = 3 OR b > ${value})`,
]);

// No sample tells how often the value of a query stands in an index, nor which rows a set has. What stands beside it in
// the condition, or in the query itself, is looked for among the samples all the same.
const searchesByQueries = ['0', '5', '40', '500', 'NULL'].flatMap((value) => [
  ...['=', 'IS', '<', '<=', '>', '>='].flatMap((operator) => [
    `SELECT a FROM t WHERE b ${operator} (SELECT ${value}) AND c = 3`,
    `SELECT a FROM t WHERE d ${operator} (SELECT ${value}) AND b = ${value}`,
  ]),
  `SELECT a FROM t WHERE b IN (SELECT ${value}) AND c = 3`,
  `SELECT a FROM t WHERE b IN (SELECT f FROM t WHERE b = ${value}) AND c = 3`,
  `SELECT a FROM t WHERE b IN (${value}, (SELECT 5)) AND c = 3`,
  `SELECT a FROM t WHERE c IN (SELECT 3) AND b = ${value}`,
  `SELECT a FROM t WHERE d BETWEEN (SELECT 5) AND ${value} AND c = 5`,
  `SELECT a FROM t WHERE d > ${value} AND d < (SELECT 60) AND c = 5`,
  `SELECT a FROM t WHERE (b, c) > (SELECT ${value}, 4) AND d > 600`,
  `SELECT a FROM t WHERE (b, c) = (SELECT ${value}, 4) AND d > 600`,
  `SELECT a FROM t WHERE (b, c) > (${value}, (SELECT 4)) AND d > 600`,
  `SELECT a FROM t WHERE (b, c) IN (SELECT ${value}, 4) AND d > 600`,
  `SELECT a FROM t WHERE (b = ${value} OR b = (SELECT 5)) AND c = 3`,
  `SELECT a FROM t WHERE b = ${value} AND c = 3 AND EXISTS (SELECT 1 FROM t AS q WHERE q.b = t.d AND q.c = 1)`,
  `SELECT (SELECT count(*) FROM t WHERE b = ${value} AND c = 3), (SELECT max(d) FROM t WHERE b > ${value} AND c = 3)`,
  `SELECT a, (SELECT q.a FROM t AS q WHERE q.b = ${value} AND q.c = t.f) FROM t WHERE d < 9`,
  `SELECT a FROM t WHERE d < 90 AND c IN (SELECT q.c FROM t AS q WHERE q.b = ${value} AND q.d > t.a)`,
]);

const laterSearchesByQueries = ['7', '10', '200', 'NULL'].flatMap((value) => [
  `SELECT a FROM t WHERE p = (SELECT 1) AND q = ${value} AND s = 3`,
  `SELECT a FROM t WHERE p = 1 AND q = (SELECT ${value}) AND s = 3`,
  `SELECT a FROM t WHERE p = 1 AND q > (SELECT ${value}) AND s = 3`,
  `SELECT a FROM t WHERE p IN (SELECT 1) AND q = ${value} AND s = 3`,
  `SELECT a FROM t WHERE p IN (SELECT 1) AND q > ${value} AND s = 3`,
  `SELECT a FROM t WHERE p = 1 AND q IN (SELECT ${value}) AND r = 'x' AND s = 3`,
  `SELECT a FROM t WHERE p = 1 AND (q, r) IN (SELECT ${value}, 'x') AND s = 3`,
  `SELECT a FROM t WHERE (p, q) IN (SELECT 1, ${value}) AND r = 'x' AND s = 3`,
  `SELECT a FROM t WHERE (p, q) = (SELECT 1, ${value}) AND r > 'r7' AND s = 3`,
  `SELECT a FROM t WHERE p = 1 AND (q, r) < (SELECT ${value}, 'x') AND s = 3`,
  `SELECT a FROM t WHERE r = (SELECT 'x') AND q = ${value} AND s = 3`,
  `SELECT a FROM t WHERE q > (SELECT ${value}) AND s = 3`,
]);

const changes = [
  'DELETE FROM t WHERE b = 0 AND c = 3',
  'DELETE FROM t WHERE b = 4 AND c = 5',
  'UPDATE t SET f = 9 WHERE b = 40 AND c = 8',
  'UPDATE t SET b = 1 WHERE b > 90 AND c > 3',
  'UPDATE t SET f = 5 WHERE d > 1100 AND c = 4',
  'DELETE FROM t WHERE d < 1000 AND b = 0 AND c = 7',
];

// What a damaged file, or a program that wrote the table by itself, leaves in it. The plan has to be that of sqlite3.
const damages = [
  { name: 'no bytes', sql: ["UPDATE sqlite_stat4 SET sample = x''"] },
  { name: 'a header alone', sql: ['UPDATE sqlite_stat4 SET sample = substr(sample, 1, 3)'] },
  { name: 'values that are cut off', sql: ['UPDATE sqlite_stat4 SET sample = substr(sample, 1, length(sample) - 1)'] },
  { name: 'a header that is too long', sql: ["UPDATE sqlite_stat4 SET sample = x'7f' || substr(sample, 2)"] },
  { name: 'random bytes', sql: ["UPDATE sqlite_stat4 SET sample = x'04ffffffff0fff01020304' WHERE rowid % 2"] },
  { name: 'types that nothing has', sql: ["UPDATE sqlite_stat4 SET sample = x'030a0b' WHERE rowid % 2",
    "UPDATE sqlite_stat4 SET sample = x'030b0a' WHERE rowid % 3 = 0"] },
  { name: 'a header too short for itself', sql: ["UPDATE sqlite_stat4 SET sample = x'0001020304' WHERE rowid % 2",
    "UPDATE sqlite_stat4 SET sample = x'01080909' WHERE rowid % 3 = 0"] },
  { name: 'NaN, and numbers and texts that end early', sql: ["UPDATE sqlite_stat4 SET sample = x'02077ff8' || x'01'",
    "UPDATE sqlite_stat4 SET sample = x'0302060140' WHERE rowid % 3 = 0",
    "UPDATE sqlite_stat4 SET sample = x'037d0165' WHERE rowid % 5 = 0"] },
  { name: 'a TEXT', sql: ["UPDATE sqlite_stat4 SET sample = 'abcdef' WHERE rowid % 3 = 0"] },
  { name: 'a number', sql: ['UPDATE sqlite_stat4 SET sample = 12345 WHERE rowid % 3 = 0'] },
  { name: 'NULL', sql: ['UPDATE sqlite_stat4 SET sample = NULL WHERE rowid % 3 = 0'] },
  { name: 'no counts', sql: ["UPDATE sqlite_stat4 SET neq = '', nlt = 'x', ndlt = NULL"] },
  { name: 'counts of other rows', sql: ["UPDATE sqlite_stat4 SET neq = '900 1', nlt = rowid, ndlt = '3 3 3 3 3'"] },
  { name: 'counts past 64 bits', sql: ["UPDATE sqlite_stat4 SET neq = '99999999999999999999 1', nlt = '-5 6'"] },
  { name: 'counts that are numbers', sql: ['UPDATE sqlite_stat4 SET neq = 40, nlt = 1.5'] },
  { name: 'the name of a missing index', sql: ["UPDATE sqlite_stat4 SET idx = 'gone' WHERE idx = 'tb'"] },
  { name: 'the name of another index', sql: ["UPDATE sqlite_stat4 SET idx = 'td' WHERE idx = 'tb'"] },
  { name: 'NULL as its index', sql: ["UPDATE sqlite_stat4 SET idx = NULL WHERE idx = 'tb'"] },
  { name: 'the name of its index in capitals', sql: ['UPDATE sqlite_stat4 SET idx = upper(idx)'] },
  { name: 'another order', sql: ['CREATE TABLE s AS SELECT * FROM sqlite_stat4 ORDER BY rowid DESC',
    'DELETE FROM sqlite_stat4', 'INSERT INTO sqlite_stat4 SELECT * FROM s', 'DROP TABLE s'] },
  { name: 'no figures beside it', sql: ['DELETE FROM sqlite_stat1'] },
  { name: 'few rows in the figures beside it', sql: ["UPDATE sqlite_stat1 SET stat = '10 5'"] },
  { name: 'a single one', sql: ['DELETE FROM sqlite_stat4 WHERE rowid % 24'] },
  { name: 'none', sql: ['DELETE FROM sqlite_stat4'] },
];

const damagedStatements = [
  ...equalities.slice(0, 20),
  ...ranges.filter((_, i) => i % 9 === 0),
  ...mixedSearches.slice(0, 40),
  ...listSearches.slice(0, 20),
];

// Records that SQLite can take for another value than the one that a reader of sound records finds in them. Every
// sample of tb gets the same one and stands for 900 rows, so what it counts for decides between tb and tc.
const misleadingRecords = [
  { name: 'the type of 0 in two bytes', record: '0480080105' },
  { name: 'the type of 1 in two bytes', record: '0480090105' },
  { name: 'the type of NULL in two bytes', record: '0480000105' },
  { name: 'the type of a text in two bytes', record: '04800f017805' },
  { name: 'the reserved type 10', record: '030a0109' },
  { name: 'the reserved type 11', record: '030b0109' },
];

const misledSearches = ['0', '1', 'NULL', "''", "'x'", "x''", '0.5'].flatMap((value) => [
  `SELECT a FROM t WHERE b IS ${value} AND c = 1`,
  `SELECT a FROM t WHERE b < ${value} AND c = 1`,
  `SELECT a FROM t WHERE b >= ${value} AND c = 1`,
]);

// The same behind a first column: of a sample of tpqr where the search knows no value of p, and of one of trq where it
// knows that of r.
const laterDamages = [
  { name: 'the reserved type 10', sql: ["UPDATE sqlite_stat4 SET sample = x'05080a000109' WHERE idx = 'tpqr'"] },
  { name: 'the reserved type 11', sql: ["UPDATE sqlite_stat4 SET sample = x'05080b000109' WHERE idx = 'tpqr'"] },
  { name: 'a reserved type before it', sql: [
    "UPDATE sqlite_stat4 SET sample = x'050a0100010709' WHERE idx = 'tpqr' AND rowid % 2",
    "UPDATE sqlite_stat4 SET sample = x'050b0100016409' WHERE idx = 'tpqr' AND rowid % 3 = 0",
  ] },
  { name: 'the type of a text in two bytes before it', sql: [
    "UPDATE sqlite_stat4 SET sample = x'05800f0101780705', neq = '1200 1100 1', nlt = '0 0 0' WHERE idx = 'trq'",
  ] },
];

// Nine in ten rows have the value 0 in b, so the samples show a guess about it to be wrong and all ways are weighed
// twice. Each time the OR needs more than half of what a FROM may look at for the sides of its ORs.
const wideSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c INT, d INT, e INT, f INT)',
  fillByPlace('t', 20000, (i) => [i, i % 10 === 0 ? i % 97 : 0, i % 7, i * 7 % 50, i % 1000, i % 900]),
  'CREATE INDEX tb ON t(b)',
  'CREATE INDEX te ON t(e)',
  'CREATE INDEX tf ON t(f)',
  'ANALYZE',
];

const wideAlternatives = [[300, 600], [180, 802]].map(([sideCount, termCount]) => {
  const sides = createChain(sideCount, (i) => `${i % 2 === 0 ? 'f' : 'e'} = ${i + 1}`, 'OR');
  const others = createChain(termCount, (i) => `c <> -${i + 1}`, 'AND');

  return `SELECT a FROM t WHERE (${sides}) AND b = 0 AND ${others} ORDER BY d`;
});

const topics = [
  { name: 'samples: frequent and rare values', setup: skewedSetup, statements: equalities },
  { name: 'samples: IN with frequent and rare values', setup: skewedSetup, statements: listSearches },
  { name: 'samples: ranges', setup: skewedSetup, statements: ranges },
  { name: 'samples: NULLs, BLOBs, and values of each type', setup: skewedSetup, statements: mixedSearches },
  { name: 'samples: texts with each collation', setup: collationSetup, statements: collatedSearches },
  { name: 'samples: LIKE and GLOB', setup: collationSetup, statements: likeSearches },
  { name: 'samples: columns behind the first one', setup: laterSetup, statements: laterSearches },
  { name: 'samples: partial indexes and expressions', setup: chosenSetup, statements: chosenSearches },
  { name: 'samples: a table without rowids', setup: keySetup, statements: keySearches },
  { name: 'samples: bound parameters', setup: skewedSetup, statements: parameterStatements },
  { name: 'samples: joins', setup: joinSetup, statements: joinSearches },
  { name: 'samples: joins with virtual tables', setup: skewedSetup, statements: besideVirtualTables },
  { name: 'samples: OR', setup: skewedSetup, statements: alternatives },
  { name: 'samples: queries within expressions', setup: skewedSetup, statements: searchesByQueries },
  { name: 'samples: columns beside a query', setup: laterSetup, statements: laterSearchesByQueries },
  { name: 'samples: changes', setup: skewedSetup, statements: changes },
  ...damages.map(({ name, sql }) => ({
    name: `samples: broken ones with ${name}`,
    setup: [...skewedSetup, ...sql],
    statements: damagedStatements,
  })),
  ...misleadingRecords.map(({ name, record }) => ({
    name: `samples: a broken one with ${name}`,
    setup: [
      ...skewedSetup,
      `UPDATE sqlite_stat4 SET sample = x'${record}', neq = '900 1', nlt = '0 0', ndlt = '0 0' WHERE idx = 'tb'`,
    ],
    statements: misledSearches,
  })),
  ...laterDamages.map(({ name, sql }) => ({
    name: `samples: broken ones of a later column with ${name}`,
    setup: [...laterSetup, ...sql],
    statements: laterSearches,
  })),
  { name: 'samples: an OR of many sides that is weighed twice', setup: wideSetup, statements: wideAlternatives },
];

export const plannerSampleCases = createPlannerCases(topics, openSamplingSession);
