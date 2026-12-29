import { createBothAnswersCases } from '../../planner/both-answers.mjs';
import { createPlannerCases } from '../../planner/sessions.mjs';
import { buildNumbers, createChain, MANY_ROWS } from '../../planner/sql-parts.mjs';

// An OR of which each side finds its rows by a search of its own, and what SQLite makes of an OR as a whole: a list of
// IN, or one comparison that holds for both sides.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d TEXT COLLATE NOCASE, e NOT NULL, f)',
  'CREATE INDEX tb ON t(b)',
  'CREATE INDEX tc ON t(c, b)',
  'CREATE INDEX td ON t(d)',
  'CREATE INDEX tp ON t(f) WHERE e > 3',
  'CREATE INDEX tx ON t(b + c)',
  'CREATE TABLE k(a, b, c, d, PRIMARY KEY (b, a DESC)) WITHOUT ROWID',
  'CREATE INDEX kc ON k(c)',
  'CREATE INDEX kd ON k(d)',
  'CREATE TABLE u(x INTEGER PRIMARY KEY, y, z)',
  'CREATE INDEX uy ON u(y)',
  'CREATE INDEX uz ON u(z)',
  `${buildNumbers(120)}
    INSERT INTO t SELECT i, i % 13, i % 7, char(65 + i % 40), i % 5, i % 11 FROM n`,
  'INSERT INTO t(b, c, d, e, f) VALUES (NULL, 1, NULL, 1, 1), (1, NULL, NULL, 4, NULL), (NULL, NULL, 2, 5, 3)',
  'INSERT INTO k SELECT a, b, c, e FROM t WHERE b IS NOT NULL AND a < 90',
  'INSERT INTO u SELECT a, b, c FROM t WHERE a < 30',
];

const conditions = [
  'b = 1 OR c = 2',
  'c = 2 OR b = 1',
  'b = 1 OR a = 5',
  'a = 5 OR a = 7 OR b = 2',
  'b = 1 OR c = 2 OR d = \'a\'',
  'b = 1 OR e = 2',
  'b = 1 OR (c = 2 AND e = 3)',
  '(b = 1 AND e = 2) OR (c = 2 AND e = 3)',
  '(b = 1 AND e = 2) OR (e = 2 AND f = 3)',
  '(b = 1 OR c = 2) AND e = 3',
  '(b = 1 OR c = 2) AND b < 9',
  '(b = 1 OR c = 2) AND (d = \'a\' OR a < 9)',
  '(b = 1 OR c = 2) AND a > 40',
  '(b = 1 OR c = 2) AND a = 14',
  '(b > 1 OR c < 2) AND f = 3 AND e > 3',
  'b = 1 OR (c = 2 AND (d = \'a\' OR a = 9))',
  'b = 1 OR (e = 2 AND (d = \'a\' OR a = 9))',
  'b = 1 OR (c = 2 OR (d = \'b\' OR a = 9))',
  'b < 1 OR b > 11',
  'b IS NULL OR c IS NULL',
  'b IS NULL OR e IS NULL',
  'b IS NOT NULL OR c IS NOT NULL',
  'b BETWEEN 1 AND 2 OR c = 3',
  '(b BETWEEN 1 AND 2 AND e = 1) OR c = 3',
  'b IN (1, 2) OR c IN (3, 4)',
  'b IN (1, 2) OR b = 3',
  'd LIKE \'a%\' OR b = 3',
  '(d LIKE \'a%\' AND 1) OR b = 3',
  '(d LIKE \'a%\' AND e = 1) OR b = 3',
  'd GLOB \'A*\' OR b = 3',
  'b + c = 3 OR a = 3',
  'b + c = 3 OR b + c = 4',
  'f = 3 AND e > 3 OR a = 5',
  '(f = 3 OR a = 5) AND e > 3',
  '(b, c) = (1, 1) OR a = 5',
  '(b, c) > (11, 3) OR a = 5',
  '((b, c) = (1, 1) AND e > 1) OR a = 5',
  '(b = 1 OR c = 2) AND (e, f) = (1, 3)',
  'likely(b = 1) OR unlikely(c = 2)',
  'likelihood(b = 1 OR c = 2, 0.01) AND a > 3',
  'b = 1 OR b = 2',
  'b = 1 OR b = 2 OR b = 3',
  '1 = b OR b = 2',
  'b = 1 OR b IS 2',
  'b = 1 OR b = \'2\'',
  'b = c OR b = 2',
  'b = c OR c = b',
  'c = b OR b = 2',
  'd = \'a\' OR d = \'b\'',
  'd = \'a\' OR d = \'b\' COLLATE BINARY',
  'd = \'a\' COLLATE BINARY OR d = \'b\' COLLATE BINARY',
  'd = \'a\' OR d = b',
  'd COLLATE NOCASE = \'a\' OR b = 1',
  'a = 1 OR a = \'2\' OR a = 3.0',
  'a = b OR a = c',
  'b = 1 OR b > 1',
  'b < 1 OR b = 1',
  'b < 2 OR b <= 1',
  'b >= 10 OR b > 11',
  'b > 1 OR b > 1',
  'b = 1 OR b = 1',
  'b = 1 OR (b = 1 AND c > 3)',
  'b > 1 OR (b = 1 AND c > 3)',
  '(b < 1 AND e = 1) OR (b = 1 AND e = 2)',
  '(b = 1 AND c > 3) OR (b = 1 AND c = 3)',
  '(b, c) > (1, 2) OR (b, c) = (1, 2)',
  'b IS NOT NULL OR b > 1',
  'b < 1 OR b > 1',
  '1 OR b = 1',
  '0 OR b = 1 OR c = 2',
  'b = 1 OR c = 2 OR 0',
  'b = 1 OR c = 2 OR NULL',
  '(b = 1 OR c = 2) OR (a = 1 AND 0)',
  'NOT (b <> 1 AND c <> 2)',
  '+b = 1 OR c = 2',
  'b = 1 OR c = 2 OR a IS NULL',
  'b = NULL OR c = 2',
  'b = 1 OR abs(c) = 2',
  'CASE WHEN b = 1 THEN 1 END OR c = 2',
  // Whether the call fails depends on whether an index could serve what stands before it.
  ...["d LIKE 'y%'", "(d LIKE 'y%' AND 1)", "((d LIKE 'y%' OR b = 2) AND a > 0)", '((b = 1 OR b = 2) AND a > 0)',
    '((b = 1 OR b > 1) AND a > 0)', '((b = 1 OR e = 1) AND f = 0)', "d LIKE '%y'"]
    .map((side) => `${side} OR (json(d) AND e IS NULL)`),
];

const orders = ['', ' ORDER BY a', ' ORDER BY b, a DESC', ' ORDER BY a DESC LIMIT 5'];

const queries = conditions.flatMap((condition) => [
  ...orders.map((order) => `SELECT a, b, c FROM t WHERE ${condition}${order}`),
  `SELECT b FROM t WHERE ${condition}`,
]);

// The table WITHOUT ROWID has no column e and no f.
const withoutRowid = conditions.filter((condition) => !/\b[ef]\b/u.test(condition)).flatMap((condition) => [
  `SELECT * FROM k WHERE ${condition}`,
  `SELECT a FROM k WHERE ${condition} ORDER BY c, a, b`,
]);

const hints = [
  'SELECT a FROM t NOT INDEXED WHERE b = 1 OR c = 2',
  'SELECT a FROM t NOT INDEXED WHERE a = 1 OR a = 2 OR b = 1',
  'SELECT a FROM t INDEXED BY tb WHERE b = 1 OR c = 2',
  'SELECT a FROM t INDEXED BY tb WHERE b = 1 OR (b = 3 AND c = 2)',
  'SELECT a FROM t INDEXED BY tc WHERE c = 1 OR (c = 3 AND b = 2)',
  'SELECT a FROM t INDEXED BY tp WHERE (f = 1 OR f = 3 AND b = 2) AND e > 3',
];

const joins = [
  'SELECT a, x FROM t, u WHERE b = y OR c = z',
  'SELECT a, x FROM t, u WHERE a = x OR b = y',
  'SELECT a, x FROM u, t WHERE (a = x OR b = y) AND c = 3',
  'SELECT a, x FROM u, t WHERE (a = x AND e = 2) OR (b = y AND c = z)',
  'SELECT a, x FROM u, t WHERE (b = 1 OR c = 2) AND y = b',
  'SELECT a, x FROM u, t WHERE (b = 1 AND y = 2) OR (c = 2 AND z = 3)',
  'SELECT a, x FROM u, t WHERE (b = 1 OR x = 2) AND a < 20',
  'SELECT a, x FROM u, t WHERE (b = 1 AND x = 2) OR (y = 3 AND a = 5)',
  'SELECT a, x FROM u CROSS JOIN t WHERE (b = 1 AND x = 2) OR (y = 3 AND a = 5)',
  'SELECT a, x FROM t CROSS JOIN u WHERE (b = 1 AND x = 2) OR (a = 5 AND y = 3)',
  'SELECT a, x FROM t LEFT JOIN u ON x = a OR y = b',
  'SELECT a, x FROM t LEFT JOIN u ON (x = a OR y = b) AND z = 3 WHERE c = 2',
  'SELECT a, x FROM t LEFT JOIN u ON x = a OR (y = b AND z = c) WHERE a < 40 OR b = 2',
  'SELECT a, x FROM t LEFT JOIN u ON y = b WHERE x = 3 OR z = 2',
  'SELECT a, x FROM t LEFT JOIN u ON y = b WHERE (x = 3 OR z = 2) AND a < 50',
  'SELECT a, x FROM t LEFT JOIN u ON x = 300 OR y = 400 WHERE a < 9',
  'SELECT a, x FROM t LEFT JOIN u ON 0 OR x = a WHERE a < 9',
  'SELECT a, x FROM t LEFT JOIN u ON x = a OR y = NULL WHERE a < 9',
  'SELECT a, x FROM t LEFT JOIN u ON x IS NULL OR y = a WHERE a < 9',
  'SELECT t.a, x, k.a FROM t LEFT JOIN u ON x = t.a OR y = t.b LEFT JOIN k ON k.c = z OR k.d = t.e WHERE t.a < 20',
  'SELECT t.a, x, k.a FROM t, u, k WHERE (x = t.a OR y = t.b) AND (k.c = z OR k.d = t.e) AND t.a < 20 AND k.b = 3',
  'SELECT t.a, x, k.a FROM t, u, k WHERE (x = t.a AND k.c = 3) OR (y = t.b AND k.d = 2 AND t.a = 5)',
  'SELECT o.a, i.a FROM t AS o, t AS i WHERE o.b + o.c = 3 AND (i.b = o.b + o.c OR i.a = o.a)',
  'SELECT o.a, i.a FROM t AS o, t AS i WHERE i.a = o.b AND (o.b = 1 OR o.c = 2)',
  'SELECT o.a, i.a FROM t AS o, t AS i WHERE i.a = o.b AND (i.b = 1 OR i.c = 2) ORDER BY o.a',
];

const changes = [
  'DELETE FROM t WHERE b = 1 OR c = 2',
  'DELETE FROM t WHERE (b = 3 AND e = 1) OR (c = 3 AND a > 9) OR a = 5',
  'DELETE FROM k WHERE c = 1 OR d = 2',
  'DELETE FROM k WHERE b = 3 OR c = 5',
  'DELETE FROM t WHERE b = 4 OR a IN (90, 91, 92)',
  'UPDATE t SET e = e + 1 WHERE b = 5 OR c = 5',
  'UPDATE t SET b = b + 1 WHERE b = 6 OR b = 7 OR c = 6',
  'UPDATE t SET a = a + 1000 WHERE b = 8 OR c = 0',
  'UPDATE k SET a = a + 1 WHERE c = 4 OR d = 1',
  'UPDATE k SET c = c + 1 WHERE c = 4 OR d = 1 OR b = 2',
  'UPDATE OR REPLACE t SET a = b WHERE a = 77 OR a = 78 OR c = 4',
  'INSERT INTO u(y, z) SELECT b, c FROM t WHERE b = 9 OR c = 6',
  'INSERT INTO t(b, c, d, e, f) SELECT b, c, d, e, f FROM t WHERE b = 9 OR c = 6',
];

const triggers = [
  'CREATE TABLE log(what)',
  'CREATE TRIGGER gone AFTER DELETE ON t BEGIN INSERT INTO log VALUES (old.a); END',
  'CREATE TRIGGER kept AFTER UPDATE ON t BEGIN DELETE FROM u WHERE x = old.a OR y = new.b; END',
];

// The second row of src ends the trigger. So the first one stays in the log only where no step before has opened the
// log to read, which a change does that gathers its rows first.
const steps = [
  'UPDATE log SET z = 1 WHERE x = 9 OR y = 9',
  'UPDATE log SET x = 9 WHERE x = 9 OR y = 9',
  'UPDATE log SET z = 1 WHERE x = 9 OR x = 8',
  'UPDATE log SET z = 1 WHERE x = 9',
  'UPDATE log SET x = 9 WHERE x = 9',
  'DELETE FROM log WHERE x = 9 OR y = 9',
  'SELECT z FROM log WHERE x = 9 OR y = 9',
];

const stepSetup = [
  'CREATE TABLE src(v)',
  'INSERT INTO src VALUES (1), (2)',
  'CREATE TABLE log(x, y, z)',
  'CREATE INDEX lx ON log(x)',
  'CREATE INDEX ly ON log(y)',
  ...steps.flatMap((step, i) => [
    `CREATE TABLE s${i}(a)`,
    `CREATE TRIGGER g${i} AFTER INSERT ON s${i} BEGIN
      ${step};
      INSERT INTO log(x) SELECT CASE WHEN v = 2 THEN RAISE(IGNORE) ELSE ${i} END FROM src;
    END`,
  ]),
];

const stepStatements = steps.flatMap((_, i) => [`INSERT INTO s${i} VALUES (1)`, 'SELECT x FROM log NOT INDEXED']);

// The index lacks b, so it covers a query only where nothing but its filter speaks of b.
const filters = [
  'length(b) < 9', 'b = 1 OR b > 1', "b LIKE '1%2'", 'b BETWEEN 1 AND 5', '(b = 1 AND a = 1) OR b > 1',
  'b > 0 AND length(b) < 9', 'b = 1 OR b = 2', 'b = 1',
];

const filterSetup = [
  'CREATE TABLE t(a, b, c)',
  "INSERT INTO t VALUES (1, 2, 'a'), (2, 1, 'b'), (NULL, NULL, 'c'), (3, 12, 'd'), (1, 1, 'e')",
  ...filters.flatMap((filter, i) => [
    `CREATE TABLE t${i}(a, b, c)`,
    `INSERT INTO t${i} SELECT * FROM t`,
    `CREATE INDEX i${i} ON t${i}(c DESC, a) WHERE ${filter}`,
  ]),
  'ANALYZE',
];

const filterStatements = filters.flatMap((filter, i) => [
  filter,
  `(${filter}) OR 0`,
  `(${filter}) OR a IN ()`,
  `((${filter}) OR false) OR false`,
  `(${filter}) OR (0 AND ${filter})`,
  `(${filter}) OR (b = 5 AND 0)`,
  `((${filter}) OR 0) AND b < 7`,
  '(b, a) = (1, 1)',
].flatMap((where) => [`SELECT c FROM t${i} WHERE ${where}`, `SELECT c FROM t${i} WHERE (${where}) AND a > 0`]));

const manySides = [
  `SELECT a FROM t WHERE ${createChain(200, (i) => (i % 2 === 0 ? `b = ${i}` : `c = ${i}`), 'OR')}`,
  `SELECT a FROM t WHERE ${createChain(300, (i) => `b = ${i % 40}`, 'OR')}`,
  `SELECT a FROM t WHERE ${createChain(40, (i) => `(b = ${i} AND c = ${i % 7})`, 'OR')}`,
  `SELECT a FROM t WHERE (b = 1 OR c = 2) AND ${createChain(100, (i) => `a <> ${i}`, 'AND')}`,
  `SELECT a FROM t WHERE ${createChain(6, (i) => `(b = ${i} OR c = ${i})`, 'AND')}`,
];

// A side that speaks of a column of an outer loop, whose value makes two columns equal.
const loopSetup = [
  'CREATE TABLE o(b INT, x, y)',
  'INSERT INTO o VALUES (1, 1, 1)',
  'CREATE TABLE s(a INT, c INT, k INTEGER PRIMARY KEY)',
  'CREATE INDEX sa ON s(a)',
  'INSERT INTO s VALUES (1, 2, 1), (1, 1, 2)',
  'CREATE TABLE m(a, b, c, k INTEGER PRIMARY KEY)',
  `${MANY_ROWS} INSERT INTO m SELECT i % 3, i % 5, i % 7, i FROM n LIMIT 60`,
  ...['a', 'b', 'c'].map((column) => `CREATE INDEX m${column} ON m(${column})`),
];

const loopStatements = [
  ...['s.a = o.b', 's.a > o.b', 'o.b = s.a', 's.a IS o.b', 's.a < o.b + 1'].map((side) =>
    `SELECT s.k FROM o CROSS JOIN s WHERE (s.a = o.b AND s.c = 1) OR (${side} AND s.c = 2)`),
  ...['o.x = m.a OR m.b = 1', 'm.a = o.x OR m.b = 1', 'o.x = m.a OR o.y = m.b', 'o.x < m.a OR m.b = 1'].map((side) =>
    `SELECT m.k FROM o CROSS JOIN m WHERE (m.c > 0 AND (${side})) OR m.c = 5`),
  ...['1 AND 1', '0 AND 1', '1 AND 3'].map((bounds) =>
    `SELECT m.k FROM o CROSS JOIN m WHERE (m.c > 0 AND o.x = m.b AND o.x BETWEEN ${bounds}) OR m.c = 5`),
];

// Beside the rows that the loops around a side give, its ways cost nearly the same.
const costSetup = [
  'CREATE TABLE q(x INT)',
  `${MANY_ROWS} INSERT INTO q SELECT i FROM n LIMIT 30`,
  'CREATE TABLE w(a INT, b REAL, c TEXT, d INT, k INTEGER, PRIMARY KEY (a, b, k)) WITHOUT ROWID',
  'INSERT INTO w VALUES (1, 2, 5, 9, 5), (2, 2, 5, 1, 1), (3, 1, 7, 2, 7)',
  'CREATE INDEX wb ON w(b, d)',
  'ANALYZE',
];

const costSources = ['w', 'w CROSS JOIN q', 'q CROSS JOIN w', 'w CROSS JOIN q AS o CROSS JOIN q'];

const costStatements = costSources.flatMap((sources) => ['', ' ORDER BY w.c'].map((order) =>
  `SELECT w.k FROM ${sources} WHERE (w.a = 0 AND w.c = 2) OR (w.b = 2 AND w.c > 0)${order}`));

// An alias brings a condition of WHERE into an ON, also as one side of an OR, and an aggregate that nobody computes. The
// COLLATE of an alias is none of the OR around it.
const aliasSetup = [
  'CREATE TABLE p(a INTEGER PRIMARY KEY, b)',
  'CREATE INDEX pb ON p(b)',
  'INSERT INTO p VALUES (1, 2), (2, 0), (3, NULL)',
  'CREATE TABLE q(x, y)',
  'CREATE INDEX qx ON q(x)',
  'CREATE INDEX qy ON q(y)',
  'INSERT INTO q VALUES (1, 1), (2, 5), (NULL, 2)',
  'CREATE TABLE r(a, b, c)',
  ...['a', 'b', 'c'].map((column) => `CREATE INDEX r${column} ON r(${column})`),
  "INSERT INTO r VALUES (1, 5, 'x'), (2, 1, 'X'), (3, 2, 'x'), (1, 2, 'x'), (4, 9, 'X')",
];

const aliasStatements = [
  ...["c COLLATE nocase = 'x'", "c COLLATE nocase = 'zz'", "c = 'X' COLLATE nocase"].flatMap((value) => [
    `SELECT ${value} AS n, a, b FROM r WHERE (b = 2 AND n) OR a = 1 LIMIT 1`,
    `SELECT ${value} AS n, a, b FROM r WHERE (b = 2 AND ${value}) OR a = 1 LIMIT 1`,
    `SELECT ${value} AS n, a, b FROM r WHERE n OR a = 1`,
    `SELECT ${value} AS n, a, b FROM r WHERE n OR 0`,
    `SELECT ${value} AS n, a, b FROM r WHERE NOT n OR 0`,
    `SELECT ${value} AS n, p.a, r.rowid FROM p LEFT JOIN r ON (r.b = 2 AND n) OR r.a = 9`,
  ]),
  'SELECT r.a COLLATE nocase AS n, p.a, r.b FROM p, r WHERE n = p.a AND p.a IN (1, 3)',
  'SELECT r.a COLLATE nocase AS n, p.a, r.b FROM r CROSS JOIN p WHERE p.a = n AND n = 1',
  'SELECT r.a COLLATE nocase AS n, r.b FROM r WHERE (n, r.b) = (1, 2) OR (r.b = 9 AND n = 4)',
  'SELECT b, a = 2 AND 0 AND count(*) AS n FROM p WHERE n OR a = 1',
  'SELECT b, 0 AND count(*) AS n FROM p WHERE b = 2 OR (a = 1 AND n)',
  'SELECT b, 1 OR count(*) AS n FROM p WHERE b = 2 OR (a = 1 AND n)',
  'SELECT q.x = 2 AS n, * FROM p LEFT JOIN q ON n OR q.y = 1',
  'SELECT q.x = 2 AS n, * FROM p LEFT JOIN q ON n AND (q.y = 5 OR q.x = p.a)',
  'SELECT q.x = p.a AS n, * FROM p LEFT JOIN q ON n OR q.y = p.b',
  'SELECT q.x = p.a OR q.y = p.b AS n, * FROM p LEFT JOIN q ON n',
  'SELECT q.x = p.a OR q.y = p.b AS n, * FROM p LEFT JOIN q ON n AND q.x',
  'SELECT p.a = q.x AS n, * FROM p LEFT JOIN q ON (n AND q.y = 1) OR (q.x = 2 AND q.y = 5)',
  'SELECT q.y IS NULL AS n, * FROM p LEFT JOIN q ON n OR q.x = p.a',
  "SELECT q.x LIKE '2%' AS n, * FROM p LEFT JOIN q ON n",
  'SELECT (p.a, p.b) = (q.x, q.y) AS n, * FROM p LEFT JOIN q ON n',
  'SELECT * FROM p LEFT JOIN q ON (p.a, 1) = (q.x, q.y) OR q.y = p.b',
  'SELECT * FROM p LEFT JOIN q ON p.a = q.x AND p.a = 1 OR q.y = p.b AND 1',
];

export const plannerOrCases = createPlannerCases([
  { name: 'an OR in a query', setup: setup, statements: [...queries, ...hints] },
  { name: 'an OR over a table WITHOUT ROWID', setup: setup, statements: withoutRowid },
  {
    name: 'an OR with rows in reverse',
    setup: setup,
    statements: ['PRAGMA reverse_unordered_selects = ON', ...queries, ...withoutRowid, ...joins],
  },
  { name: 'an OR in a join', setup: setup, statements: joins },
  { name: 'an OR beside a column of an outer loop', setup: loopSetup, statements: loopStatements },
  { name: 'an OR whose sides cost nearly the same', setup: costSetup, statements: costStatements },
  { name: 'an OR with statistics', setup: [...setup, 'ANALYZE'], statements: [...queries, ...joins] },
  { name: 'an OR in a change', setup: setup, statements: changes },
  { name: 'an OR in a change that sets off a trigger', setup: [...setup, ...triggers], statements: changes },
  { name: 'an OR in a step of a trigger', setup: stepSetup, statements: stepStatements },
  { name: 'an OR beside the filter of a partial index', setup: filterSetup, statements: filterStatements },
  { name: 'an OR of many sides', setup: setup, statements: manySides },
  { name: 'an OR beside an alias', setup: aliasSetup, statements: aliasStatements },
]);

// SQLite reads c for both sides from the index of the first one, where it has another place than in that of the second.
export const plannerOrBesideQueryCases = createBothAnswersCases({
  subject: 'planner: an OR beside a value with a query',
  commandSet: 'planner',
  setup: [
    'CREATE TABLE p(a INT, b INT, c INT)',
    'CREATE INDEX pa ON p(a, b, c)',
    'CREATE INDEX pb ON p(b, c)',
    'INSERT INTO p VALUES (1, 7, 1), (5, 9, 1), (8, 2, 2)',
    'CREATE TABLE q(y INT)',
    'INSERT INTO q VALUES (10), (20)',
  ],
  topics: [
    {
      name: 'a value that goes up',
      statements: [
        'SELECT (SELECT count(*) FROM (SELECT (SELECT p.c * 10) AS y FROM p WHERE a = 1 OR b = 2) WHERE y = q.y) FROM q',
      ],
      sqliteAnswer: ['i:1', 'i:0'],
      packageAnswer: ['i:1', 'i:1'],
    },
  ],
});
