import { createPlannerCases } from '../../planner/sessions.mjs';
import { buildChainTables, conditionsOfOn, smallTables } from '../../planner/joined-tables.mjs';
import { FAILING, fillByPlace, writeStatistics } from '../../planner/sql-parts.mjs';

// RIGHT and FULL JOIN: which rows without a match each of them gives, behind which others, and by which way the last
// pass over the right side finds them.

const rightWords = ['RIGHT JOIN', 'FULL JOIN'];
const joinWords = ['JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN'];

const matches = {
  name: 'the ON of a RIGHT and a FULL JOIN',
  setup: smallTables,
  statements: rightWords.flatMap((join) => [
    ...conditionsOfOn, 'b.id IN (1, 2, 3)', 'b.z LIKE \'x%\' AND a.id = b.x', 'b.id = 9 AND a.x = b.x',
  ].flatMap((condition) => [
    `SELECT * FROM a ${join} b ON ${condition}`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} WHERE a.x > 1`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} WHERE b.x > 1`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} WHERE b.x > 1 AND a.x IS NULL`,
    `SELECT a.id, b.z FROM a ${join} b ON ${condition} WHERE a.y IS NULL`,
    `SELECT a.id, b.id, c.k FROM a ${join} b ON ${condition} LEFT JOIN c ON c.x = b.x`,
    `SELECT a.id, b.id, c.k FROM a ${join} b ON ${condition} JOIN c ON c.x IS a.x`,
    `SELECT a.id, b.id, c.k FROM c LEFT JOIN a ON c.x = a.id ${join} b ON ${condition}`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} ORDER BY b.x, a.id DESC LIMIT 4`,
  ])),
};

const strengths = {
  name: 'what WHERE leaves of a RIGHT and a FULL JOIN',
  setup: smallTables,
  statements: [
    'b.x = 1', 'a.x = 1', 'a.x = b.x', 'b.x IS NOT NULL', 'a.x IS NOT NULL', 'a.x IS NULL', 'b.x IS NULL',
    'a.x = 1 OR b.x = 7', 'a.x = 1 OR a.id = 2', 'a.id IS NULL', 'b.id IS NULL', 'a.x + 1 AND b.z IS NOT NULL',
    'a.x IN (1, 2)', 'a.x NOT IN (1)', 'b.x NOT IN ()', 'coalesce(a.x, 5) = 5', 'likely(a.x = 2)', 'a.x IS 2',
    'a.x BETWEEN 1 AND 2', '2 BETWEEN b.x AND 5', 'a.x IS NOT NULL AND b.id > 1', 'b.id > 1 AND a.x IS NOT NULL',
    '?', '0', 'a.y = \'p\' AND b.z = \'p\'',
  ].flatMap((condition) => [
    ...rightWords.map((join) => `SELECT a.id, b.id FROM a ${join} b ON a.x = b.x WHERE ${condition}`),
    ...['a LEFT JOIN c ON c.x = a.id', 'c RIGHT JOIN a ON c.x = a.id', 'c FULL JOIN a ON c.x = a.id',
      'c JOIN a ON c.x = a.x AND a.id IN (c.x AND 1, 2)', 'c LEFT JOIN a ON c.x = a.x AND a.id IN (c.x AND 1, 2)']
      .flatMap((left) => joinWords
        .map((join) => `SELECT a.id, b.id, c.k FROM ${left} ${join} b ON a.x = b.x WHERE ${condition}`)),
    `SELECT a.id, b.id, c.k FROM a RIGHT JOIN b ON a.x = b.x JOIN c ON c.x = 2 AND ${condition}`,
    `SELECT a.id, b.id, c.k FROM a JOIN b ON a.x = b.x AND ${condition} RIGHT JOIN c ON c.x = b.id`,
  ]),
};

const chainSetup = [
  ...buildChainTables(4),
  'CREATE INDEX i2 ON t2(b)',
  'CREATE UNIQUE INDEX i4 ON t4(b, a)',
];
const wordsOfThree = joinWords.flatMap((first) =>
  joinWords.flatMap((second) => joinWords.map((third) => [first, second, third])));

const chains = ['a', 'b'].map((column) => ({
  name: `several outer joins by the column ${column}`,
  setup: chainSetup,
  statements: wordsOfThree.flatMap((words) => {
    const from = `t1${words.map((word, i) => ` ${word} t${i + 2} ON t${i + 2}.${column} = t${i + 1}.a`).join('')}`;
    const apart = `t1${words.map((word, i) => ` ${word} t${i + 2} ON t${i + 2}.${column} = t1.c`).join('')}`;

    return [
      `SELECT * FROM ${from}`,
      `SELECT * FROM ${apart}`,
      `SELECT t1.a, t4.b FROM ${from} WHERE t2.b > 1`,
      `SELECT t1.a, t3.b FROM ${from} WHERE t3.b IS NULL AND t4.c = 2`,
      `SELECT t2.a, t4.a FROM ${apart} WHERE t1.a IS NULL ORDER BY t4.a, t2.a LIMIT 5`,
      `SELECT count(*), max(t3.a), min(t4.b) FROM ${from}`,
      `SELECT t1.a FROM ${from} LIMIT 3 OFFSET 2`,
    ];
  }),
}));

const sharedColumns = {
  name: 'NATURAL and USING of a RIGHT and a FULL JOIN',
  setup: smallTables,
  statements: rightWords.flatMap((join) => [
    `SELECT * FROM a NATURAL ${join} b`,
    `SELECT * FROM a NATURAL ${join} c`,
    `SELECT x FROM a NATURAL ${join} c`,
    `SELECT * FROM a ${join} b USING (x)`,
    `SELECT * FROM a ${join} b USING (id, x)`,
    `SELECT id FROM a ${join} b USING (id) WHERE id > 2`,
    `SELECT id FROM a ${join} b USING (id) ORDER BY id DESC`,
    `SELECT x, a.x, b.x FROM a ${join} b USING (x) ORDER BY x, b.id`,
    `SELECT x, count(*) FROM a ${join} b USING (x) GROUP BY x`,
    `SELECT DISTINCT x FROM a ${join} b USING (x)`,
    `SELECT x FROM a ${join} b USING (x) WHERE x IS NULL`,
    `SELECT x FROM a ${join} b USING (x) WHERE x = 2`,
    ...joinWords.flatMap((next) => [
      `SELECT * FROM a ${join} b USING (x) ${next} c USING (x)`,
      `SELECT * FROM a ${next} b USING (x) ${join} c USING (x)`,
      `SELECT x, a.x, b.x, c.x FROM a ${join} b USING (x) ${next} c USING (x) WHERE x > 1`,
      `SELECT x, a.id, k FROM a NATURAL ${next} b NATURAL ${join} c ORDER BY x, k`,
      `SELECT * FROM a ${join} b USING (id) ${next} empty USING (id)`,
      `SELECT * FROM a ${join} empty USING (id) ${next} b USING (id)`,
    ]),
  ]),
};

const emptySides = {
  name: 'a RIGHT and a FULL JOIN of an empty table',
  setup: smallTables,
  statements: rightWords.flatMap((join) => [
    `SELECT * FROM a ${join} empty`,
    `SELECT * FROM empty ${join} a`,
    `SELECT * FROM empty ${join} a ON empty.x = a.x`,
    `SELECT * FROM empty ${join} empty AS other ON empty.x = other.x`,
    ...joinWords.flatMap((next) => [
      `SELECT a.id, b.id FROM a ${join} empty ON empty.id = a.id ${next} b ON b.x = a.x`,
      `SELECT a.id, b.id FROM empty ${join} a ON empty.id = a.id ${next} b ON b.x = a.x`,
      `SELECT a.id, b.id FROM a ${next} b ON b.x = a.x ${join} empty ON empty.id = a.id`,
      `SELECT a.id, b.id FROM a ${join} b ON b.x = a.x ${next} empty ON empty.id = a.id`,
      `SELECT a.id, b.id FROM a ${join} b ON b.id = a.x ${next} empty ON empty.x = a.id`,
      `SELECT a.id, b.id FROM a, empty ${next} b ${join} c ON c.x = a.id`,
      `SELECT a.id, b.id, c.k FROM a ${join} b ON b.id = a.id ${next} empty ON empty.x = b.x ${next} c ON c.x = b.x`,
      `SELECT a.id, b.id, c.k FROM a JOIN b ON b.id = a.id ${join} c ON c.x = b.x ${next} empty ON empty.x = b.x`,
    ]),
  ]),
};

const lastPasses = {
  name: 'the last pass of a RIGHT JOIN',
  setup: [
    'CREATE TABLE l(p INTEGER PRIMARY KEY, q NOT NULL, r)',
    'CREATE TABLE t(id INTEGER PRIMARY KEY, x, y INT, z TEXT, n NOT NULL)',
    'CREATE INDEX tx ON t(x)',
    'CREATE INDEX ty ON t(y, z)',
    'CREATE INDEX tz ON t(z) WHERE x > 1',
    'CREATE INDEX te ON t(x + y)',
    'CREATE INDEX tn ON t(z COLLATE nocase)',
    "INSERT INTO l VALUES (1, 1, 1), (2, 1, 2), (3, 3, NULL), (7, 'k', 3)",
    fillByPlace('t', 24, (i) =>
      [i + 1, i % 5 === 4 ? 'NULL' : i % 5, i % 7, ["'a'", "x'61'", "'Ab'", 'NULL'][i % 4], i]),
  ],
  statements: [
    't.id = 5', 't.id IN (5, 6, 1)', 't.id > 20', 't.id BETWEEN 3 AND 6', 't.x = 2', 't.x IN (2, 3)',
    't.y = 3 AND t.z > \'a\'', 't.z LIKE \'a%\'', 't.z GLOB \'a*\'', 't.z = \'a\' AND t.x > 1', 't.x + t.y = 4',
    't.x = 1 OR t.y = 2', 't.x = 1 OR t.id = 2 OR t.y = 6', '(t.x = 1 OR t.y = 2) AND t.id > 5',
    't.x = 1 AND l.p IS NULL', 't.x = l.p', 't.x IS l.p', 't.x = 1 AND l.p IS NOT 1', 't.x = coalesce(l.p, 3)', '(t.x = 1 OR t.y = l.p)',
    '(t.x, t.y) = (1, 2)', '(t.x, t.y) > (2, 2)', 't.rowid IS NULL AND t.y = 1', 't.y = 1 AND t.rowid IS NULL',
    't.rowid IS NULL AND abs(t.y) = 1', 'abs(t.y) = 1 AND t.rowid IS NULL', 't.n IS NULL OR t.y = 1',
    'abs(t.y) COLLATE nocase = 1 AND t.n IS NULL AND t.x = 1', 'likely(t.y = 1)', 'unlikely(t.x = 1) AND t.y = 1',
    'l.p IS NULL AND t.y = 1', 'l.q IS NULL', 'l.q IS NULL AND t.x = 1', 'l.p = 1 OR t.y = 1', '? AND t.x = 1',
    't.x IS NULL', 't.x IS NOT NULL AND t.y = 1', 't.x = 1 AND t.x = 2', 't.x = 1.0', 't.y = \'3\'', 't.x = \'1\'',
    '0', 'NULL', 't.x < 3 AND t.x > 1 AND t.y < 5',
  ].flatMap((condition) => [
    ...rightWords.map((join) => `SELECT l.p, t.id FROM l ${join} t ON t.x = l.p WHERE ${condition}`),
    `SELECT l.p, t.id FROM l RIGHT JOIN t ON t.id = l.p AND l.r > 1 WHERE ${condition}`,
    `SELECT l.p, t.id, t.x + t.y FROM l RIGHT JOIN t ON t.x + t.y = l.p WHERE ${condition}`,
    `SELECT l.p, t.id FROM l AS other JOIN l ON l.p = other.q RIGHT JOIN t ON t.y = l.p WHERE ${condition}`,
    `SELECT l.p, t.id, o.p FROM l RIGHT JOIN t ON t.x = l.p FULL JOIN l AS o ON o.p = t.id WHERE ${condition}`,
    `SELECT l.p, t.id, o.p FROM l RIGHT JOIN t ON t.x = l.p JOIN l AS o ON o.p = t.id WHERE ${condition}`,
    `SELECT l.p, count(*), max(t.id) FROM l RIGHT JOIN t ON t.x = l.p WHERE ${condition} GROUP BY l.p`,
    `SELECT t.x, count(*) FROM l RIGHT JOIN t ON t.x = l.p GROUP BY t.x HAVING ${condition}`,
    // WHERE makes an inner join of the last one, whose ON no row fulfils.
    `SELECT l.p, t.id FROM l RIGHT JOIN t ON t.x = l.p LEFT JOIN l AS o ON o.p IS NULL WHERE o.q > 0 AND ${condition}`,
  ]),
};

// The last pass asks WHERE of the entry of its index, and then the body of the loops asks it once more of the row. The
// loops before wrote its queries, which both of them reuse.
const queriesOfLastPasses = [
  { name: 'columns', indexes: ['CREATE INDEX ra ON r(a)', 'CREATE INDEX rv ON r(v, w)'] },
  { name: 'expressions', indexes: ['CREATE INDEX re ON r(a + b)', 'CREATE INDEX rj ON r(json_quote(c), a)'] },
  { name: 'some rows', indexes: ['CREATE INDEX rp ON r(a, v) WHERE b > 0', 'CREATE INDEX rq ON r(v) WHERE a > 1'] },
].flatMap(({ name, indexes }) => ['', ' WITHOUT ROWID'].map((option) => ({
  name: `queries in the last pass of a RIGHT JOIN by an index of ${name}${option}`,
  setup: [
    'CREATE TABLE l(x, y)',
    'INSERT INTO l VALUES (1, 2), (3, 4), (NULL, 5), (2, 2)',
    `CREATE TABLE r(k INTEGER PRIMARY KEY, a, b, c, v AS (a + b), w AS (json_quote(c)))${option}`,
    'INSERT INTO r '
      + "VALUES (1, 1, 2, 'p'), (2, 3, 4, 'q'), (3, 5, 6, NULL), (4, 2, 2, '7'), (5, NULL, 1, 'q'), (6, 7, 1, 'p')",
    'CREATE TABLE u(p PRIMARY KEY, q)',
    "INSERT INTO u VALUES (1, 'p'), (3, 'q'), (7, '\"q\"'), (8, 1), (11, 2)",
    ...indexes,
  ],
  statements: [
    'r.a > (SELECT 1)', 'r.v = (SELECT 11)', 'r.a + r.b > (SELECT 4)', 'r.a IN (SELECT p FROM u)',
    'r.v IN (SELECT p FROM u)', 'r.a + r.b IN (SELECT p FROM u)', 'r.v NOT IN (SELECT p FROM u)',
    'r.v > 4 AND r.w IN (SELECT q FROM u)', '(r.a, r.v) IN (SELECT p, p + 6 FROM u)', '(r.a, r.v) > (SELECT 2, 5)',
    'r.a > 1 AND EXISTS (SELECT 1 FROM u WHERE p = r.v ORDER BY q)',
    'r.v > 4 AND EXISTS (SELECT 1 FROM u WHERE q = r.w)',
    'r.a > 1 AND (SELECT q FROM u WHERE p = r.a + r.b) IS NOT NULL', 'r.v = 11 OR r.a = (SELECT 3)',
    'r.a > 1 AND r.v IN (SELECT q FROM u WHERE p >= r.b)', 'coalesce(l.x, (SELECT r.v)) > 1',
    "r.a > 1 AND json_array((SELECT r.w)) <> '[\"q\"]'", '(SELECT l.x IS NULL) AND r.v > 3',
  ].flatMap((condition) => [
    ...rightWords.map((join) => `SELECT l.x, r.k, r.v FROM l ${join} r ON l.x = r.a WHERE ${condition}`),
    `SELECT l.x, r.k FROM l RIGHT JOIN r ON l.x = r.a AND ${condition}`,
    `SELECT l.x, r.k, r.w FROM l FULL JOIN r ON l.x = r.v AND ${condition} WHERE r.a > 1`,
    `SELECT l.x, r.k FROM l RIGHT JOIN r ON l.x = r.a AND ${condition} WHERE ${condition}`,
    `SELECT l.x, r.k, m.p FROM l RIGHT JOIN r ON l.x = r.a FULL JOIN u AS m ON m.p = r.v WHERE ${condition}`,
    `SELECT count(*), json_group_array(r.w) FROM l RIGHT JOIN r ON l.x = r.a WHERE ${condition}`,
    `SELECT s.x, (SELECT sum(r.v) FROM l RIGHT JOIN r ON l.x = r.a AND r.v <> s.x WHERE ${condition}) FROM l AS s`,
  ]),
})));

const keyed = {
  name: 'RIGHT and FULL JOIN of tables WITHOUT ROWID',
  setup: [
    'CREATE TABLE m(a, b, v, PRIMARY KEY (a, b)) WITHOUT ROWID',
    'CREATE INDEX mv ON m(v)',
    'CREATE TABLE n(b COLLATE NOCASE, a, w, PRIMARY KEY (b DESC)) WITHOUT ROWID',
    'CREATE TABLE o(x INTEGER PRIMARY KEY, y TEXT)',
    "INSERT INTO m VALUES (1, 'x', 10), (1, 'y', 20), (2, 'x', 30), (3, 'z', NULL)",
    "INSERT INTO n VALUES ('X', 1, 'n1'), ('y', 2, 'n2'), ('q', 3, 'n3')",
    "INSERT INTO o VALUES (1, 'x'), (2, 'X'), (3, 'y'), (20, NULL)",
  ],
  statements: rightWords.flatMap((join) => [
    `SELECT * FROM m ${join} n ON m.b = n.b`,
    `SELECT * FROM n ${join} m ON m.b = n.b AND m.a = n.a`,
    `SELECT * FROM n ${join} m ON m.a = n.a`,
    `SELECT v FROM n ${join} m ON m.a = n.a ORDER BY n.b DESC, m.b`,
    `SELECT v FROM n ${join} m ON m.a = n.a WHERE m.b > 'x'`,
    `SELECT v FROM n ${join} m ON m.a = n.a WHERE m.a = 1 OR m.v = 30`,
    `SELECT * FROM o ${join} m ON m.a = o.x AND m.b = o.y`,
    `SELECT * FROM o ${join} m ON m.v = o.x`,
    `SELECT o.x, m.a FROM o ${join} m ON m.v = o.x`,
    `SELECT o.x, m.v FROM o ${join} m ON m.v = o.x WHERE m.v > 10`,
    `SELECT * FROM o ${join} n ON n.b = o.y`,
    `SELECT * FROM o ${join} n ON n.b = o.y ${join} m ON (m.a, m.b) = (n.a, o.y)`,
    `SELECT * FROM m ${join} o ON o.x = m.v ${join} n USING (a)`,
  ]),
};

// Where the key is the tree of the table, what reads a VIRTUAL column is still checked behind all the rest, in both
// passes of the join and for the side of an OR.
const checkOrders = {
  name: 'the order of the conditions of a RIGHT JOIN of a table WITHOUT ROWID',
  setup: [
    'CREATE TABLE a(id INTEGER PRIMARY KEY, x)',
    'CREATE TABLE m(a, b, s, v AS (typeof(b)), PRIMARY KEY (a)) WITHOUT ROWID',
    'CREATE INDEX ms ON m(s)',
    'CREATE INDEX mb ON m(b, s)',
    'INSERT INTO a VALUES (1, 1), (2, 5)',
    'INSERT INTO m VALUES (1, 1, 1), (2, 2, 1), (3, NULL, 2)',
  ],
  statements: ['LEFT JOIN', ...rightWords].flatMap((join) => [
    "m.v = 'x' AND a.x < json('x')", "m.s = 7 AND a.x < json('x')", "m.v = 'x' AND m.s < json('x')",
    "m.a > 0 AND m.v = 'x' AND m.s < json('x')", "m.b > 0 AND m.v = 'x' AND m.s < json('x')",
    "m.b > 0 AND m.v = 'x' AND m.a < json('x')", "m.b > 0 AND m.a = 9 AND m.s < json('x')",
    "(m.a = 1 AND m.v = 'x' AND m.b < json('x')) OR m.a = 2", "(m.b = 1 AND m.v = 'x' AND m.s < json('x')) OR m.s = 2",
  ].flatMap((condition) => [
    `SELECT a.id, m.a FROM a ${join} m ON ${condition}`,
    `SELECT a.id, m.a FROM a ${join} m ON m.a = a.id AND ${condition}`,
    `SELECT a.id, m.a FROM a ${join} m ON a.id = 9 WHERE ${condition}`,
    `SELECT a.id, m.a, b.id FROM a JOIN m ON ${condition} ${join} a AS b ON b.id = m.b`,
  ])),
};

const specialIndexes = {
  name: 'partial and expression indexes beside a RIGHT JOIN',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
    'CREATE TABLE u(a, b, c TEXT, d INT)',
    'CREATE INDEX up ON u(a) WHERE b > 1',
    'CREATE INDEX uq ON u(d, a) WHERE c = 5',
    'CREATE INDEX ux ON u(a + b)',
    "CREATE INDEX uy ON u(coalesce(c, 'none'), a)",
    'CREATE INDEX uz ON u(b IS NULL, d)',
    'INSERT INTO t VALUES (1, 2, 3), (2, 3, 4), (3, 4, 5), (9, NULL, NULL)',
    'INSERT INTO u VALUES '
      + "(1, 1, '5', 1), (1, 2, '5', 2), (2, 1, NULL, 3), (2, 2, '5', NULL), (3, NULL, 'x', 1), (NULL, 5, 5, 5)",
  ],
  statements: rightWords.flatMap((join) => [
    `SELECT * FROM t ${join} u ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.a FROM t ${join} u ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.a FROM t ${join} u ON u.a = t.a WHERE u.b > 1`,
    `SELECT t.a, u.b FROM t ${join} u INDEXED BY up ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.b FROM t ${join} u INDEXED BY up ON u.a = t.a AND u.b > 1 WHERE u.b > 1`,
    `SELECT t.a, u.b FROM t ${join} u INDEXED BY up ON u.a = t.a WHERE u.b > 1`,
    `SELECT t.a, u.c, u.d FROM t ${join} u INDEXED BY uq ON u.d = t.a AND u.c = 5 WHERE u.c = 5`,
    `SELECT t.a, u.b FROM u INDEXED BY up ${join} t ON u.a = t.a AND u.b > 1 WHERE u.b > 1`,
    `SELECT t.a, u.b FROM u ${join} t ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.a + u.b FROM t ${join} u ON u.a + u.b = t.b`,
    `SELECT t.a, u.a + u.b FROM t ${join} u INDEXED BY ux ON u.a + u.b = t.b`,
    `SELECT u.a + u.b FROM t ${join} u INDEXED BY ux ON u.a + u.b = t.b WHERE u.a + u.b > 1`,
    `SELECT u.a + u.b FROM t ${join} u ON u.a + u.b > t.b ORDER BY u.a + u.b`,
    `SELECT t.a, u.a + u.b FROM u INDEXED BY ux ${join} t ON u.a + u.b = t.b`,
    `SELECT t.a, u.a + u.b FROM u INDEXED BY ux ${join} t ON u.a + u.b = t.b WHERE u.a + u.b IS NULL OR t.a > 1`,
    `SELECT t.a, coalesce(u.c, 'none') FROM u INDEXED BY uy ${join} t ON coalesce(u.c, 'none') = '5' AND u.a = t.a`,
    `SELECT t.a, coalesce(u.c, 'none') FROM t ${join} u INDEXED BY uy ON coalesce(u.c, 'none') = '5' AND u.a = t.a`,
    `SELECT t.a, u.b IS NULL FROM u INDEXED BY uz ${join} t ON (u.b IS NULL) = 0 AND u.d = t.a WHERE u.b IS NULL`,
    `SELECT t.a, u.b IS NULL FROM u INDEXED BY uz ${join} t ON (u.b IS NULL) = 0 AND u.d = t.a WHERE (u.b IS NULL) = 1`,
    `SELECT t.a, u.b IS NULL, x.a FROM u INDEXED BY uz ${join} t ON (u.b IS NULL) = 0 AND u.d = t.a `
      + `${join} t AS x ON x.a = (u.b IS NULL)`,
    `SELECT max(coalesce(u.c, 'none')) FROM u INDEXED BY uy ${join} t ON u.a = t.a GROUP BY t.a`,
  ]),
};

const alternatives = {
  name: 'an OR over several indexes beside a RIGHT JOIN',
  setup: [
    ...smallTables,
    'CREATE INDEX ax ON a(x)',
    'CREATE INDEX ay ON a(y)',
    'CREATE INDEX bz ON b(z)',
  ],
  statements: rightWords.flatMap((join) => [
    'b.x = a.id OR b.z = a.y', 'b.id = a.id OR b.x = a.x', 'a.x = b.id OR a.y = b.z',
    '(b.x = 2 OR b.z = \'p\') AND a.id = 1', 'a.x = 2 OR a.y = \'p\'',
  ].flatMap((condition) => [
    `SELECT a.id, b.id FROM a ${join} b ON ${condition}`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} WHERE b.x = 2 OR b.z = 'p'`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} WHERE (b.x = 2 OR b.z = 'p') AND b.id < 3`,
    `SELECT a.id, b.id FROM a ${join} b ON ${condition} WHERE a.x = 2 OR b.z = 'r'`,
    `SELECT a.id, b.id, c.k FROM a JOIN b ON ${condition} ${join} c ON c.x = b.x`,
    `SELECT a.id, b.id, c.k FROM a LEFT JOIN b ON ${condition} ${join} c ON c.x = b.x WHERE c.x = 2 OR c.k = 'k5'`,
    `SELECT a.id, b.id, c.k FROM c ${join} a ON c.x = a.id JOIN b ON ${condition}`,
    `SELECT a.id, b.id, c.k FROM c ${join} a ON c.x = a.id LEFT JOIN b ON ${condition} WHERE a.x = 9 OR a.y = 'r'`,
  ])),
};

const orders = {
  name: 'orders and groups over a RIGHT JOIN',
  setup: smallTables,
  statements: rightWords.flatMap((join) => [
    `SELECT a.id, b.x FROM a ${join} b ON a.x = b.x ORDER BY a.id`,
    `SELECT a.id, b.x FROM a ${join} b ON a.x = b.x ORDER BY b.id`,
    `SELECT a.id, b.x FROM a ${join} b ON a.x = b.x ORDER BY a.id, b.x DESC LIMIT 3`,
    `SELECT a.id, b.id, c.w FROM a ${join} b ON a.id = b.id JOIN c ON c.x = b.x ORDER BY c.x, c.w LIMIT 2`,
    `SELECT a.id, c.w FROM a ${join} b ON a.id = b.id JOIN c ON c.x IN (1, 2) ORDER BY c.w LIMIT 3`,
    `SELECT DISTINCT b.x FROM a ${join} b ON a.x = b.x`,
    `SELECT DISTINCT a.x FROM a ${join} b ON a.x = b.x ORDER BY a.x DESC`,
    `SELECT DISTINCT a.id FROM a ${join} b ON a.x = b.x`,
    `SELECT min(b.x) FROM a ${join} b ON a.x = b.x`,
    `SELECT max(b.x) FROM a ${join} b ON a.x = b.x`,
    `SELECT min(a.id), max(a.id) FROM a ${join} b ON a.x = b.x`,
    `SELECT min(a.id) FROM a ${join} b ON a.x = b.x WHERE b.id > 3`,
    `SELECT min(b.id) FROM a ${join} b ON a.x = b.x`,
    `SELECT max(c.w) FROM a ${join} b ON a.id = b.id JOIN c ON c.x = b.x`,
    `SELECT a.id, count(b.x), total(b.id) FROM a ${join} b ON a.x = b.x GROUP BY a.id`,
    `SELECT b.x, group_concat(a.id) FROM a ${join} b ON a.x = b.x GROUP BY b.x ORDER BY b.x DESC`,
    `SELECT a.id FROM a ${join} b ON a.x = b.x GROUP BY a.id HAVING a.id IS NULL`,
    `SELECT a.id, b.id FROM a ${join} b ON a.x = b.x AND ${FAILING}`,
    `SELECT a.id, b.id FROM empty ${join} a ON 1 JOIN b ON ${FAILING}`,
  ]),
};

// The source of an inner join on the left of a RIGHT JOIN is searched by its own ON alone, and not by all of that.
const leftOfRight = {
  name: 'an inner join on the left of a RIGHT JOIN',
  setup: smallTables,
  statements: [
    'b.x IS NOT NULL', 'b.x IS NOT NULL AND b.x < 5', 'b.x NOTNULL AND b.id > 1', 'b.x > 1', 'b.x = a.x', 'b.x IS a.x',
    'b.x IN (1, 2)', 'b.x BETWEEN 1 AND 3', 'b.x = 1 OR b.x = 2', 'b.x > 1 OR b.x = 1', '(b.x, b.id) > (1, 2)',
    'b.x IN (a.x, 7) AND b.id > 2', 'b.id = a.x', 'b.id = a.id AND a.x > 1',
  ].flatMap((condition) => rightWords.flatMap((join) => [
    `SELECT a.id, b.id, c.k FROM a JOIN b ON ${condition} ${join} c ON c.x = b.x`,
    `SELECT a.id, b.id, c.k FROM a CROSS JOIN b ON ${condition} ${join} c ON c.w = b.id * 10`,
    `SELECT a.id, b.id, c.k FROM a CROSS JOIN b INDEXED BY bx ON ${condition} ${join} c ON c.x = a.x`,
    `SELECT a.id, b.id, c.k FROM a, b ${join} c ON c.x = a.x WHERE ${condition}`,
    `SELECT a.id, b.id, c.k FROM a JOIN b ${join} c ON c.x = a.x AND ${condition}`,
    `SELECT a.id, b.id, c.k FROM c ${join} a ON c.x = a.id JOIN b ON ${condition} ORDER BY c.k, b.id, a.id`,
  ])),
};

const statisticsSetup = [
  'CREATE TABLE big(id INTEGER PRIMARY KEY, p, q)',
  'CREATE TABLE side(id INTEGER PRIMARY KEY, p, q)',
  'CREATE INDEX sp ON side(p)',
  'CREATE TABLE plain(p, q)',
  'CREATE TABLE other(p, q)',
  fillByPlace('big', 30, (i) => [i + 1, i % 9, i % 4]),
  fillByPlace('side', 20, (i) => [2 * i, i % 13, i % 3]),
  fillByPlace('plain', 15, (i) => [i, i % 5 === 0 ? 'NULL' : i % 4]),
  fillByPlace('other', 12, (i) => [i % 6, i]),
];

const filled = [
  { name: 'automatic indexes beside a RIGHT JOIN', rows: [] },
  {
    name: 'Bloom filters beside a RIGHT JOIN',
    rows: [['big', null, '1000000'], ['side', 'sp', '1000 2'], ['plain', null, '100000'], ['other', null, '50000']],
  },
].map(({ name, rows }) => ({
  name: name,
  setup: [...statisticsSetup, ...writeStatistics(rows)],
  statements: rightWords.flatMap((join) => [
    `SELECT big.id, side.id FROM big ${join} side ON side.p = big.p AND side.q > 0`,
    `SELECT big.id, side.id FROM big ${join} side ON side.p = big.p WHERE side.q > 0`,
    `SELECT big.id, side.id FROM big ${join} side ON side.id = big.p WHERE side.q > 0`,
    `SELECT big.id, side.id FROM big ${join} side ON side.p IS big.p WHERE side.q > 0`,
    `SELECT big.id, plain.p FROM big ${join} plain ON plain.q = big.q`,
    `SELECT big.id, plain.p FROM big ${join} plain ON plain.q = big.q WHERE plain.p > 3`,
    `SELECT big.id, plain.p, other.q FROM big JOIN plain ON plain.p = big.p ${join} other ON other.p = plain.q`,
    `SELECT big.id, plain.p, other.q FROM big LEFT JOIN plain ON plain.p = big.p ${join} other ON other.p = plain.q`,
    `SELECT big.id, plain.p, other.q FROM big ${join} plain ON plain.p = big.p JOIN other ON other.p = plain.q`,
    `SELECT big.id, plain.p, other.q FROM big ${join} plain ON plain.p = big.p LEFT JOIN other ON other.p = plain.q`,
    `SELECT big.id, side.id FROM big ${join} plain ON plain.p = big.p JOIN side ON side.p = plain.q AND side.q = 1`,
    `SELECT big.id, side.id FROM big JOIN side ON side.p = big.q AND side.q = 1 ${join} plain ON plain.p = big.p`,
    `SELECT big.id, side.id FROM plain ${join} big ON plain.p = big.p JOIN side ON side.p IS plain.q AND side.q = 1`,
    `SELECT big.id, side.id FROM plain ${join} big ON plain.p = big.p JOIN side ON side.id = big.q WHERE side.q = 1`,
    `SELECT count(*) FROM big ${join} plain ON plain.p = big.p JOIN other ON other.p = 77 AND plain.q = other.q`,
  ]),
}));

const changes = {
  name: 'the rows of a RIGHT JOIN put into a table',
  setup: [
    ...smallTables,
    'CREATE TABLE kept(p, q)',
    'CREATE TABLE log(p, q)',
    'CREATE TRIGGER t AFTER INSERT ON kept WHEN new.p IS NULL '
      + 'BEGIN INSERT INTO log SELECT a.id, b.id FROM a RIGHT JOIN b ON a.x = b.x AND b.id = new.q; END',
  ],
  statements: rightWords.flatMap((join) => [
    `INSERT INTO kept SELECT a.id, b.id FROM a ${join} b ON a.x = b.x`,
    'SELECT * FROM kept',
    'SELECT * FROM log',
    `INSERT INTO b SELECT NULL, a.id, b.id FROM a ${join} b ON a.x = b.x WHERE b.id < 10`,
    'SELECT * FROM b',
    `INSERT INTO kept SELECT k.p, other.q FROM kept AS k ${join} kept AS other ON k.p = other.q WHERE other.q < 3`,
    'SELECT * FROM kept',
    'DELETE FROM kept',
  ]),
};

// The last pass of a RIGHT JOIN can have 99 others around it, in its own query and in those that run within each other.
// A query behind FROM that gathers its rows first runs apart, so that those of the query around it do not count.
const joinOften = (name, count) => Array.from({ length: count }, (_, place) =>
  ` RIGHT JOIN u AS ${name}${place} ON ${name}${place}.a = 1`).join('');
const nested = {
  name: 'RIGHT JOINs around each other up to the limit of SQLite',
  setup: ['CREATE TABLE t(a)', 'CREATE TABLE u(a)', 'INSERT INTO t VALUES (1)', 'INSERT INTO u VALUES (1), (2)'],
  statements: [[2, 2], [49, 50], [50, 49], [50, 50], [49, 51], [51, 49], [60, 60]].flatMap(([outer, inner]) => [
    `SELECT count((SELECT count(*) FROM t AS i${joinOften('i', inner)} WHERE i.a IS o0.a)) `
      + `FROM t AS o${joinOften('o', outer)}`,
    `SELECT count(*) FROM t AS o${joinOften('o', outer)} `
      + `JOIN (SELECT count(*) AS n FROM t AS i${joinOften('i', inner)}) AS s ON s.n >= o0.a`,
  ]),
};

export const plannerOuterJoinCases = createPlannerCases([
  matches, strengths, ...chains, sharedColumns, emptySides, lastPasses, ...queriesOfLastPasses, keyed, checkOrders,
  specialIndexes, alternatives, orders, leftOfRight, ...filled, changes, nested,
]);
