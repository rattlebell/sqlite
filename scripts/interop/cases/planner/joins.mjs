import { createPlannerCases } from '../../planner/sessions.mjs';
import { buildChainTables, conditionsOfOn, joinWords, smallTables } from '../../planner/joined-tables.mjs';
import { FAILING, fillByPlace, writeStatistics } from '../../planner/sql-parts.mjs';

// Queries over several tables: in which order the planner takes them, how it finds the rows of each, and which rows it
// gives in which order, on both sides.

const innerJoins = {
  name: 'two and three tables',
  setup: smallTables,
  statements: [
    'SELECT * FROM a, b',
    'SELECT * FROM a, b WHERE a.x = b.x',
    'SELECT * FROM b, a WHERE a.x = b.x',
    'SELECT * FROM a, b WHERE a.id = b.id',
    'SELECT * FROM a, b WHERE a.id = b.x AND b.id > 1',
    'SELECT a.y FROM a, b WHERE a.x < b.x',
    'SELECT a.y, c.w FROM a, c WHERE a.x = c.x',
    'SELECT a.y, c.w FROM a, c WHERE a.x = c.x AND c.w > a.id * 10',
    'SELECT a.y, c.w FROM a, c WHERE c.k = \'k\' || a.id',
    'SELECT * FROM a, b, c WHERE a.x = b.x AND b.x = c.x',
    'SELECT * FROM a, b, c WHERE a.x = b.x AND a.x = c.x',
    'SELECT * FROM a, b, c WHERE a.id = b.x AND c.x = b.id',
    'SELECT * FROM a, b, c WHERE a.x = b.x AND b.x IN (1, 2) AND c.x = 2',
    'SELECT * FROM a, b, c WHERE a.id + b.id = 4 AND c.x = b.x',
    'SELECT 1 FROM a, b, c WHERE a.id = 3',
    'SELECT * FROM a, empty',
    'SELECT * FROM empty, a',
    'SELECT * FROM a, empty, b WHERE a.id = b.id',
    'SELECT * FROM a, b WHERE a.x IS b.x',
    'SELECT * FROM a, b WHERE a.x IS NOT DISTINCT FROM b.x AND a.x IS NULL',
    'SELECT * FROM a, b WHERE 0',
    'SELECT * FROM a, b WHERE a.id = 1 AND ? IS NULL',
    'SELECT * FROM a, b WHERE a.id = 9 AND abs(-9223372036854775808)',
    'SELECT * FROM a JOIN b ON a.x = b.x JOIN c ON c.x = a.x WHERE c.w > 10',
    'SELECT * FROM a JOIN b ON a.x = b.x AND b.id > 2',
    'SELECT * FROM a JOIN b ON 1',
    'SELECT * FROM a JOIN b ON 0',
    'SELECT * FROM a INDEXED BY nothing, b',
    'SELECT * FROM a, b INDEXED BY bx WHERE b.x = a.x',
    'SELECT * FROM a, b NOT INDEXED WHERE b.x = a.x',
    'SELECT * FROM a, b INDEXED BY bx WHERE b.id = a.id',
    'SELECT rowid FROM a, b',
    'SELECT * FROM a, a',
  ],
};

const joinForms = {
  name: 'NATURAL, USING and CROSS JOIN',
  setup: smallTables,
  statements: [
    'SELECT * FROM a NATURAL JOIN b',
    'SELECT * FROM a NATURAL LEFT JOIN b',
    'SELECT * FROM a NATURAL JOIN c',
    'SELECT * FROM a NATURAL JOIN b NATURAL JOIN c',
    'SELECT * FROM b NATURAL LEFT JOIN a NATURAL LEFT JOIN c',
    ...joinWords.flatMap((join) => [
      `SELECT * FROM a ${join} b USING (x)`,
      `SELECT * FROM a ${join} b USING (id, x)`,
      `SELECT x FROM a ${join} b USING (x) ORDER BY x`,
      `SELECT * FROM a ${join} b USING (x) ${join} c USING (x)`,
      `SELECT a.x, b.x, c.x FROM a ${join} c USING (x) JOIN b USING (x)`,
      `SELECT * FROM c ${join} a ON c.x = a.id`,
      `SELECT * FROM c ${join} a ON c.x = a.id WHERE c.w > 10 AND a.y IS NOT 'q'`,
      `SELECT * FROM b ${join} a ${join} c ON a.x = c.x AND b.id = a.id`,
      `SELECT * FROM a ${join} empty`,
      `SELECT * FROM empty ${join} a`,
      `SELECT * FROM a ${join} b ON a.x = b.x ORDER BY b.id DESC, a.id LIMIT 3`,
    ]),
    'SELECT * FROM a CROSS JOIN b, c WHERE a.x = c.x AND b.id = a.id',
    'SELECT * FROM c, a CROSS JOIN b WHERE a.x = c.x AND b.id = a.id',
    'SELECT * FROM b CROSS JOIN a WHERE b.x = 1 AND a.id = 1',
  ],
};

const leftJoins = {
  name: 'the ON of a LEFT JOIN',
  setup: smallTables,
  statements: conditionsOfOn.flatMap((condition) => [
    `SELECT * FROM a LEFT JOIN b ON ${condition}`,
    `SELECT a.id, b.id FROM a LEFT JOIN b ON ${condition} WHERE a.x > 1`,
    `SELECT a.id, b.z FROM a LEFT JOIN b ON ${condition} WHERE b.z IS NULL`,
    `SELECT a.id, b.id, c.k FROM a LEFT JOIN b ON ${condition} LEFT JOIN c ON c.x = b.x`,
    `SELECT a.id, b.id, c.k FROM c LEFT JOIN a ON c.x = a.id LEFT JOIN b ON ${condition}`,
    `SELECT a.id, b.id, c.k FROM a LEFT JOIN b ON ${condition} JOIN c ON c.x IS b.x`,
    `SELECT a.id, b.id FROM a LEFT JOIN b ON ${condition} ORDER BY b.x, a.id DESC LIMIT 4`,
  ]),
};

const madeInner = {
  name: 'a LEFT JOIN that WHERE makes inner',
  setup: smallTables,
  statements: [
    'b.x = 1', 'b.id > 1', 'b.x > a.x', 'b.x IS NOT NULL', 'b.x IS NULL', 'b.x IS 1', 'b.x + 1', 'NOT b.x',
    'NOT b.x = 1',
    'b.x = 1 OR b.x = 2', 'b.x = 1 OR a.x = 2', 'b.x = 1 AND a.x = 1', 'a.x = 1 AND b.x IS NOT NULL',
    'b.x IS NOT NULL AND a.x = 1', 'b.x IN (1, 2)', 'b.x NOT IN (1)', 'b.x NOT IN (1, 3)', 'b.x IN ()', 'b.x NOT IN ()',
    'b.x BETWEEN 1 AND 2', '2 BETWEEN b.x AND 5', '2 BETWEEN b.x AND b.id', 'a.x NOT BETWEEN b.x AND 5',
    'likely(b.x = 1)', 'likely(b.x) = 1', 'abs(b.x) = 1', 'b.x COLLATE nocase = 1', 'CAST(b.x AS TEXT) = \'1\'',
    'CASE WHEN b.x = 1 THEN 1 END', 'b.x IS TRUE', '(b.x, b.id) = (1, 1)', 'b.x || \'\' = \'1\'', '-b.x < 0',
    'coalesce(b.x, 5) = 5', 'b.x = 1 IS NOT NULL', 'b.x', 'likely(b.x IS NOT NULL)', '(b.x AND a.x) > 0', '~b.id < -2',
    'b.x > 0 AND b.x < 5', 'a.id AND (b.x AND b.id)',
  ].flatMap((condition) => [
    `SELECT a.id, b.id FROM a LEFT JOIN b ON a.x = b.x WHERE ${condition}`,
    `SELECT a.id, b.id, c.k FROM a LEFT JOIN b ON a.x = b.x LEFT JOIN c ON c.x = b.x AND c.w > 10 WHERE ${condition}`,
    `SELECT a.id, b.id, c.k FROM c LEFT JOIN a ON c.x = a.x LEFT JOIN b ON a.id = b.id WHERE ${condition}`,
    `SELECT a.id, b.id, c.k FROM a LEFT JOIN b ON a.x = b.x JOIN c ON c.x = 2 AND ${condition}`,
  ]),
};

const unread = {
  name: 'a LEFT JOIN that nobody reads',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
    'CREATE TABLE u(a INTEGER PRIMARY KEY, b UNIQUE, c)',
    'CREATE TABLE v(a, b, c, PRIMARY KEY (a, b)) WITHOUT ROWID',
    'CREATE TABLE w(a, b)',
    'CREATE INDEX wa ON w(a)',
    'CREATE UNIQUE INDEX wp ON w(b) WHERE a > 1',
    'INSERT INTO t VALUES (1, 1, 1), (2, 2, 1), (3, 3, 2), (4, NULL, 9)',
    'INSERT INTO u VALUES (1, 1, 1), (2, 2, 2), (3, NULL, 3), (5, NULL, 4)',
    'INSERT INTO v VALUES (1, 1, 1), (1, 2, 2), (2, 1, 3), (2, 2, 4)',
    'INSERT INTO w VALUES (1, 1), (1, 2), (2, 1), (2, 2), (2, NULL)',
  ],
  statements: [
    'u ON u.a = t.a', 'u ON u.a = t.b', 'u ON u.b = t.b', 'u ON u.c = t.c', 'u ON u.b IS t.b',
    'u ON u.a = t.a AND u.c > 1', 'u ON u.a = t.a AND t.b > 1', 'u ON u.a = 1', 'u ON u.a = 7', 'u ON 0', 'u ON 1',
    'v ON v.a = t.a', 'v ON v.a = t.a AND v.b = 1',
    'v ON v.a = t.a AND v.b = t.b', 'v ON v.a = t.a AND v.b > 1', 'w ON w.a = t.a', 'w ON w.b = t.b AND w.a > 1',
    'u ON u.a IN (t.a, 1)', 'u ON u.a IN (t.a)', 'u ON (u.a, u.b) = (t.a, t.b)',
  ].flatMap((join) => [
    `SELECT t.a FROM t LEFT JOIN ${join}`,
    `SELECT t.a FROM t LEFT JOIN ${join} ORDER BY t.c, t.a DESC`,
    `SELECT t.a FROM t LEFT JOIN ${join} WHERE t.b > 1`,
    `SELECT t.a FROM t LEFT JOIN ${join} LEFT JOIN u AS last ON last.a = t.c`,
    `SELECT t.a, last.b FROM t LEFT JOIN ${join} LEFT JOIN u AS last ON last.a = t.c`,
    `SELECT t.a FROM t CROSS JOIN w AS first ON first.b = t.a LEFT JOIN ${join}`,
    `SELECT t.a, ${join[0]}.a FROM t LEFT JOIN ${join}`,
    `SELECT t.a FROM t LEFT JOIN ${join} ORDER BY ${join[0]}.a`,
    `SELECT t.a FROM t LEFT JOIN ${join} WHERE ${join[0]}.a IS NULL`,
  ]),
};

const chain = Array.from({ length: 6 }, (_, i) => i + 1);

const chains = {
  name: 'chains of joins',
  setup: [
    ...buildChainTables(chain.length),
    'CREATE INDEX i2 ON t2(b)',
    'CREATE INDEX i4 ON t4(b, c)',
    'CREATE UNIQUE INDEX i5 ON t5(b, a)',
  ],
  statements: joinWords.flatMap((join) => ['a', 'b', 'c'].flatMap((column) => {
    const joined = chain.slice(1).map((place) => ` ${join} t${place} ON t${place}.${column} = t${place - 1}.a`);
    const reversed = chain.slice(0, -1).toReversed()
      .map((place) => ` ${join} t${place} ON t${place}.a = t${place + 1}.${column}`);

    return [
      `SELECT * FROM t1${joined.join('')}`,
      `SELECT t1.a, t6.b FROM t1${joined.join('')} ORDER BY t6.a, t1.a DESC`,
      `SELECT t1.a FROM t1${joined.join('')} WHERE t3.b > 1`,
      `SELECT t1.a FROM t1${joined.slice(0, 3).join('')} WHERE t2.c = 1 AND t4.a IS NULL`,
      `SELECT * FROM t6${reversed.join('')} LIMIT 5`,
      `SELECT t6.a, t1.b FROM t6${reversed.join('')} ORDER BY t6.c, t1.b LIMIT 5 OFFSET 1`,
    ];
  })),
};

const dimensions = Array.from({ length: 8 }, (_, i) => i + 1);

const starSetup = [
  `CREATE TABLE fact(id INTEGER PRIMARY KEY, ${dimensions.map((place) => `f${place}`).join(', ')}, v)`,
  ...dimensions.flatMap((place) => [
    `CREATE TABLE d${place}(k INTEGER PRIMARY KEY, name, size)`,
    `CREATE INDEX dn${place} ON d${place}(name)`,
    `INSERT INTO d${place} VALUES (1, 'one', ${place}), (2, 'two', 1), (3, 'three', 2)`,
  ]),
  'CREATE INDEX f1i ON fact(f1)',
  'CREATE INDEX f23i ON fact(f2, f3)',
  fillByPlace('fact', 12, (i) => [i + 1, ...dimensions.map((place) => 1 + (i * place) % 3), i]),
];

const starStatements = [2, 4, 6, 8].flatMap((count) => {
  const taken = dimensions.slice(0, count);
  const tables = taken.map((place) => `d${place}`);
  const equalities = taken.map((place) => `f${place} = d${place}.k`);
  const list = tables.join(', ');
  const condition = equalities.join(' AND ');
  const leftJoins = tables.map((table, i) => `LEFT JOIN ${table} ON ${equalities[i]}`).join(' ');

  return [
    `SELECT * FROM fact, ${list} WHERE ${condition}`,
    `SELECT v FROM ${list}, fact WHERE ${condition} AND d1.name = 'one'`,
    `SELECT v FROM ${list}, fact WHERE ${condition} AND d2.name > 'one' ORDER BY d1.size, v`,
    `SELECT v FROM fact, ${list} WHERE ${condition} AND d1.size + d2.size > 2 ORDER BY v LIMIT 4`,
    `SELECT v FROM fact ${leftJoins}`,
    `SELECT v, d2.name FROM fact ${leftJoins} WHERE d1.size > 1`,
  ];
});

// Only a scan of a whole dimension costs more in a star, not the way over the sides of an OR.
const starOfSides = {
  name: 'a star whose dimension is found by an OR',
  setup: [
    'CREATE TABLE fact(a INTEGER, b, PRIMARY KEY (a DESC)) WITHOUT ROWID',
    'CREATE TABLE d(a, b INTEGER PRIMARY KEY, c)',
    'CREATE INDEX da ON d(a)',
    'INSERT INTO fact VALUES (1, 2), (2, 3), (3, 1)',
    'INSERT INTO d VALUES (1, 1, 1), (2, 2, 1), (1, 3, 2), (NULL, 4, 3)',
    ...writeStatistics([['d', null, '8']]),
  ],
  statements: [
    'd3.b < f.b OR d3.b = 3', 'd3.b < f.b OR d3.b = f.b', 'd3.b < f.b OR d3.a = f.a', 'd3.b < f.b',
  ].flatMap((found) => [
    `SELECT d1.b, d3.b FROM d AS d1 JOIN fact AS f ON f.b < d1.b JOIN d AS d3 ON (${found}) JOIN d AS d4 ON d4.b = f.a`,
    `SELECT d1.b, d3.b FROM d AS d1, fact AS f, d AS d3, d AS d4 WHERE f.a + 1 <= d1.b AND d4.b = f.a AND (${found})`,
    `SELECT f.b FROM fact AS f, d AS d1, d AS d2, d AS d3 WHERE d1.b = f.a AND d2.b = f.b AND (${found})`,
  ]),
};

const buildCounts = (factCounts, dimensionCount) => [
  ['fact', 'f1i', factCounts[0]],
  ['fact', 'f23i', factCounts[1]],
  ...dimensions.map((place) => [`d${place}`, `dn${place}`, `${dimensionCount * place} ${place}`]),
];

const stars = [
  { name: 'a star without statistics', rows: [] },
  { name: 'a star with a large middle', rows: buildCounts(['1000000 300000', '1000000 300000 90000'], 1000) },
  { name: 'a star with a middle that is small', rows: buildCounts(['500 100', '500 200 50'], 2000) },
].map(({ name, rows }) => ({
  name: name,
  setup: [...starSetup, ...writeStatistics(rows)],
  statements: starStatements,
}));

const orders = {
  name: 'orders over two tables',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
    'CREATE INDEX tb ON t(b)',
    'CREATE UNIQUE INDEX tc ON t(c)',
    'CREATE TABLE u(a, b, c)',
    'CREATE INDEX uab ON u(a, b DESC)',
    'CREATE INDEX ub ON u(b)',
    'CREATE TABLE k(a, b, c, PRIMARY KEY (a, b)) WITHOUT ROWID',
    'INSERT INTO t VALUES (1, 2, 5), (2, 1, 4), (3, 2, 3), (4, NULL, 2), (5, 1, 1)',
    'INSERT INTO u VALUES (1, 1, 1), (1, 2, 2), (2, 5, 3), (2, NULL, 4), (3, 3, 5), (NULL, 1, 6), (5, 1, 7)',
    'INSERT INTO k VALUES (1, 1, 1), (1, 2, 2), (2, 1, 3), (3, 7, 4), (5, 5, 5)',
  ],
  statements: [
    't.a', 't.a, u.b', 't.a, u.b DESC', 't.a DESC, u.b', 't.a DESC, u.b DESC', 't.b, u.b', 't.b, t.a, u.b DESC',
    't.c, u.b DESC', 't.c DESC, u.rowid', 'u.b', 'u.b, t.a', 'u.a, u.b DESC', 'u.a, t.b', 'u.a DESC, u.b',
    't.a, t.b, u.b DESC', 't.a, u.a, u.b DESC', 't.a, u.a, u.b DESC, u.c', 't.a + 1, u.b', 't.a, u.b DESC NULLS FIRST',
    't.b NULLS LAST, u.b', 'u.a, t.a, u.b DESC', 'u.rowid, t.a', 't.a, 5, u.b DESC', 't.c, t.b, u.a, u.b DESC',
  ].flatMap((order) => [
    `SELECT t.a, u.b, u.c FROM t, u WHERE t.a = u.a ORDER BY ${order}`,
    `SELECT t.a, u.b, u.c FROM t, u WHERE t.a = u.a ORDER BY ${order} LIMIT 3`,
    `SELECT t.a, u.b, u.c FROM t LEFT JOIN u ON t.a = u.a ORDER BY ${order}`,
    `SELECT t.a, u.b, u.c FROM u CROSS JOIN t WHERE t.a = u.a ORDER BY ${order} LIMIT 2 OFFSET 1`,
    `SELECT t.a, u.b, u.c FROM t, u WHERE t.a = u.a AND u.b IN (1, 2) ORDER BY ${order} LIMIT 3`,
    `SELECT t.a, u.b, u.c, k.c FROM t, u, k WHERE t.a = u.a AND k.a = t.a ORDER BY ${order}, k.b`,
    `SELECT t.a, u.b, k.c FROM k LEFT JOIN t ON t.a = k.a LEFT JOIN u ON u.a = t.b ORDER BY k.a, k.b, ${order}`,
  ]),
};

const rowValues = {
  name: 'rows of values across tables',
  setup: [
    ...smallTables,
    'CREATE TABLE pairs(p, q, r)',
    'CREATE INDEX pq ON pairs(p, q)',
    "INSERT INTO pairs VALUES (1, 1, 'a'), (1, 2, 'b'), (2, 2, 'c'), (2, NULL, 'd'), (3, 3, 'e'), (NULL, 1, 'f')",
  ],
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    '(p, q) = (a.id, a.x)', '(a.id, a.x) = (p, q)', '(p, q) = (a.id, 2)', '(p, q) > (a.id, 1)', '(p, q) >= (a.id, a.x)',
    '(p, q) < (a.x, a.id)', '(q, p) = (a.id, a.x)', '(p, a.x) = (a.id, q)', '(p, q) IS (a.id, a.x)',
    '(p, r) = (a.id, a.y)',
    '(p, q) BETWEEN (a.id, 1) AND (a.id, 2)', 'p = a.id AND (q, r) > (a.x, \'a\')',
  ].flatMap((condition) => [
    `SELECT * FROM a ${join} pairs ON ${condition}`,
    `SELECT a.id, r FROM a ${join} pairs ON ${condition} WHERE a.x > 1 ORDER BY r`,
    `SELECT a.id, r, b.id FROM a ${join} pairs ON ${condition} ${join} b ON (b.x, b.id) = (p, q)`,
  ])),
};

const selfJoins = {
  name: 'a table joined with itself',
  setup: [
    'CREATE TABLE node(id INTEGER PRIMARY KEY, parent, name)',
    'CREATE INDEX np ON node(parent)',
    'CREATE UNIQUE INDEX nn ON node(name)',
    "INSERT INTO node VALUES (1, NULL, 'root'), (2, 1, 'a'), (3, 1, 'b'), (4, 2, 'aa'), (5, 2, 'ab'), (6, 5, 'aba')",
  ],
  statements: [
    'SELECT * FROM node AS x, node AS y WHERE x.parent = y.id',
    'SELECT x.name, y.name FROM node AS x, node AS y WHERE x.id = y.id',
    'SELECT x.name, y.name FROM node AS x LEFT JOIN node AS y ON y.parent = x.id',
    'SELECT x.name, y.name FROM node AS x LEFT JOIN node AS y ON y.id = x.parent ORDER BY y.name, x.name',
    'SELECT x.name, y.name, z.name FROM node AS x JOIN node AS y ON y.parent = x.id JOIN node AS z ON z.parent = y.id',
    'SELECT x.name, y.name, z.name FROM node x LEFT JOIN node y ON y.parent = x.id LEFT JOIN node z ON z.parent = y.id',
    "SELECT x.name FROM node AS x, node AS y WHERE y.name = 'a' AND x.parent = y.id",
    'SELECT x.name, y.name FROM node AS x, node AS y WHERE x.name < y.name',
    'SELECT x.name, y.name FROM node AS x, node AS y WHERE x.parent = y.parent AND x.id < y.id',
    'SELECT x.id, y.id FROM node AS x NATURAL JOIN node AS y',
    'SELECT x.id, y.id FROM node AS x, node AS y WHERE x.rowid = y.rowid ORDER BY x.id DESC',
  ],
};

const keyed = {
  name: 'joins of tables WITHOUT ROWID',
  setup: [
    'CREATE TABLE m(a, b, v, PRIMARY KEY (a, b)) WITHOUT ROWID',
    'CREATE INDEX mv ON m(v)',
    'CREATE TABLE n(b COLLATE NOCASE, a, w, PRIMARY KEY (b DESC)) WITHOUT ROWID',
    'CREATE TABLE o(x INTEGER PRIMARY KEY, y TEXT)',
    "INSERT INTO m VALUES (1, 'x', 10), (1, 'y', 20), (2, 'x', 30), (3, 'z', NULL)",
    "INSERT INTO n VALUES ('X', 1, 'n1'), ('y', 2, 'n2'), ('q', 3, 'n3')",
    "INSERT INTO o VALUES (1, 'x'), (2, 'X'), (3, 'y'), (20, NULL)",
  ],
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    `SELECT * FROM m ${join} n ON m.b = n.b`,
    `SELECT * FROM m ${join} n ON n.b = m.b`,
    `SELECT * FROM n ${join} m ON m.b = n.b AND m.a = n.a`,
    `SELECT * FROM n ${join} m ON m.a = n.a`,
    `SELECT v FROM n ${join} m ON m.a = n.a ORDER BY n.b DESC, m.b`,
    `SELECT * FROM o ${join} m ON m.a = o.x AND m.b = o.y`,
    `SELECT * FROM o ${join} m ON m.v = o.x`,
    `SELECT o.x, m.a FROM o ${join} m ON m.v = o.x`,
    `SELECT * FROM o ${join} n ON n.b = o.y`,
    `SELECT * FROM o ${join} n ON n.b = o.y ${join} m ON (m.a, m.b) = (n.a, o.y)`,
    `SELECT * FROM m ${join} o ON o.x = m.v ${join} n USING (a)`,
  ]),
};

// Behind the key of an index of a UNIQUE constraint stands the primary key, of one column or of two. How many rows
// sqlite3 takes to have the same values up to there decides between ways that cost the same.
const keysBehindUnique = {
  name: 'primary keys behind the column of a unique index',
  setup: [
    'CREATE TABLE around(a INTEGER, b TEXT, c NUMERIC, x TEXT)',
    'CREATE INDEX ax ON around((x OR 1) DESC)',
    'CREATE TABLE one(a INT UNIQUE, b INT UNIQUE, c VARCHAR(10), PRIMARY KEY (a DESC)) WITHOUT ROWID',
    'CREATE TABLE two(a INT UNIQUE, b INT UNIQUE, c VARCHAR(10), PRIMARY KEY (a DESC, c)) WITHOUT ROWID',
    "INSERT INTO one VALUES (2, NULL, ''), ('NaN', NULL, 3), ('A', 'a ', 4), (4, NULL, 5)",
    'INSERT INTO two SELECT * FROM one',
    'ANALYZE',
  ],
  statements: ['one', 'two'].flatMap((table) => ['LEFT', 'FULL'].flatMap((join) => [
    `SELECT s.a FROM around AS s ${join} JOIN ${table} AS t USING (a, b)`,
    `SELECT s.a FROM around AS s ${join} JOIN ${table} AS t USING (a, b) GROUP BY s.a`,
    `SELECT s.a FROM json_each('[1]') AS e, around AS s ${join} JOIN ${table} AS t USING (a, b) GROUP BY s.a`,
    ...['(a, b) GROUP BY s.a', '(a, b, c) GROUP BY s.a', '(a, b) ORDER BY s.c'].map((rest) =>
      `SELECT s.a FROM json_tree('[1]') AS d, json_each('[1]') AS e, around AS s ON (s.x OR 1) IN (e.value, d.value) `
        + `${join} JOIN ${table} AS t USING ${rest}`),
  ])),
};

// The conditions of two tables by which an index over an expression, or one that lacks rows, can serve.
const specialIndexes = {
  name: 'partial and expression indexes of a joined table',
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
    'CREATE TABLE r(a NOT NULL, b)',
    'CREATE INDEX rx ON r(b + 1)',
    'INSERT INTO r VALUES (1, 1), (2, 2)',
  ],
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    // No row passes the test, and yet its column is one that the index lacks.
    `SELECT t.a FROM r ${join} t ON (r.a COLLATE rtrim IS NULL)`,
    `SELECT t.a FROM r ${join} t WHERE (r.a COLLATE rtrim IS NULL)`,
    `SELECT t.a FROM r ${join} t WHERE (r.a COLLATE rtrim IS NULL) OR t.a = 1`,
    `SELECT * FROM t ${join} u ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.a FROM t ${join} u ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.a FROM t ${join} u ON u.a = t.a WHERE u.b > 1`,
    `SELECT t.a, u.b FROM t ${join} u INDEXED BY up ON u.a = t.a AND u.b > 1`,
    `SELECT t.a, u.b FROM t ${join} u INDEXED BY up ON u.a = t.a WHERE u.b > 1`,
    `SELECT t.a, u.c, u.d FROM t ${join} u INDEXED BY uq ON u.d = t.a AND u.c = 5`,
    `SELECT t.a, u.c, u.d FROM t ${join} u INDEXED BY uq ON u.d = t.a AND u.c = '5'`,
    `SELECT t.a, u.c || 'x' FROM t ${join} u INDEXED BY uq ON u.d = t.a AND u.c = 5 AND u.a > 0`,
    `SELECT t.a, u.a + u.b FROM t ${join} u ON u.a + u.b = t.b`,
    `SELECT t.a, u.a + u.b FROM t ${join} u ON u.a + u.b = t.b ORDER BY u.a + u.b`,
    `SELECT t.a, coalesce(u.c, 'none') FROM t ${join} u ON coalesce(u.c, 'none') = 'none' AND u.a = t.a`,
    `SELECT t.a, coalesce(u.c, 'none') FROM t ${join} u INDEXED BY uy ON coalesce(u.c, 'none') = '5' AND u.a = t.a`,
    `SELECT t.a, coalesce(u.c, 'none'), u.a FROM t ${join} u INDEXED BY uy ON coalesce(u.c, 'none') = t.b`,
    `SELECT t.a, u.b IS NULL, u.d FROM t ${join} u INDEXED BY uz ON (u.b IS NULL) = 1 AND u.d = t.a`,
    `SELECT t.a, u.b IS NULL FROM t ${join} u INDEXED BY uz ON (u.b IS NULL) = 0 AND u.d = t.a `
      + 'WHERE (u.b IS NULL) OR t.a > 1',
    `SELECT t.a, u.b IS NULL, x.a FROM t ${join} u INDEXED BY uz ON (u.b IS NULL) = 0 AND u.d = t.a `
      + 'JOIN t AS x ON x.a = (u.b IS NULL)',
    `SELECT u.a + u.b, x.a FROM u INDEXED BY ux ${join} t AS x ON x.a = u.a + u.b WHERE u.a + u.b > 0`,
    `SELECT u.a + u.b, x.a FROM u INDEXED BY ux ${join} t AS x ON x.a IN (u.a + u.b, 1) WHERE u.a + u.b > 0`,
    `SELECT u.a + u.b, x.a FROM u INDEXED BY ux ${join} t AS x ON x.a > u.a + u.b WHERE u.a + u.b > 0`,
  ]),
};

// What follows for a loop from an equality with a column of a loop inside of it.
const equivalences = {
  name: 'columns that are equal to each other',
  setup: [
    ...smallTables,
    'CREATE TABLE e(p INT, q INT, r)',
    'CREATE INDEX ep ON e(p)',
    'CREATE INDEX eq ON e(q)',
    'INSERT INTO e VALUES (1, 1, 1), (2, 2, 2), (2, 3, 3), (3, 2, 4)',
    'CREATE TABLE f(p INT, q INT, r)',
    'CREATE INDEX fp ON f(p)',
    'INSERT INTO f VALUES (1, 1, 1), (2, 2, 2), (3, 2, 3), (NULL, 2, 4)',
    'CREATE TABLE g(s TEXT, t TEXT COLLATE nocase)',
    "INSERT INTO g VALUES ('x', 'x'), ('X', 'X'), ('q', 'Q')",
    'CREATE TABLE h(s TEXT, t TEXT COLLATE nocase)',
    "INSERT INTO h VALUES ('x', 'X'), ('X', 'x')",
    'CREATE VIEW computed AS SELECT DISTINCT +p AS y, +r AS z FROM f',
    'CREATE VIEW collated AS SELECT y COLLATE binary AS y, z FROM computed',
  ],
  statements: [
    // The COLLATE around a column of a view goes up with it, and the column below has no affinity as the other one.
    ...['o.y ISNULL', 'o.y = 2', 'c.y = 2', 'c.y IN (1, 2)', 'o.y > 1'].flatMap((condition) =>
      ['=', 'IS'].map((operator) =>
        `SELECT * FROM computed AS c JOIN collated AS o ON c.y ${operator} o.y WHERE ${condition} ORDER BY c.y, o.y`)),
    // What follows compares by the collation of its own column, and by that of the value where the value came first.
    ...["n = 'X'", "'X' = n", "n IS 'X'", "n IN ('X', 'q')", "(n = 'X' OR n = 'q')", "+n = 'X'"].map((condition) =>
      `SELECT h.s COLLATE nocase AS n, g.s FROM g CROSS JOIN h WHERE g.s = h.s AND ${condition}`),
    ...['h.s = a.t', 'a.t = h.s', 'h.s = a.s', 'h.s IN (a.t)', 'a.t IS h.s'].map((condition) =>
      `SELECT * FROM h AS a CROSS JOIN g CROSS JOIN h WHERE g.s = h.s AND ${condition}`),
    ...['h.t = a.s', 'a.s = h.t', 'h.t IN (a.s)'].map((condition) =>
      `SELECT * FROM h AS a CROSS JOIN g CROSS JOIN h WHERE h.t = g.t AND ${condition}`),
    'SELECT * FROM e, f WHERE e.p = f.p AND f.p = 2',
    'SELECT * FROM e, f WHERE e.p = f.p AND e.p = 2',
    'SELECT * FROM e CROSS JOIN f WHERE e.p = f.p AND f.p = 2',
    'SELECT * FROM e CROSS JOIN f WHERE e.r = f.r AND f.r = 2',
    'SELECT * FROM e CROSS JOIN f WHERE e.p = f.p AND f.p IN (1, 3)',
    'SELECT * FROM e CROSS JOIN f WHERE e.r = f.q AND f.q IN (1, 3)',
    'SELECT * FROM e CROSS JOIN f WHERE e.p = f.p AND f.p > 1',
    'SELECT * FROM e CROSS JOIN f WHERE e.p = f.q AND e.q = f.q AND f.q = 2',
    'SELECT * FROM a CROSS JOIN e CROSS JOIN f WHERE a.id = f.p AND e.p = f.p',
    'SELECT * FROM a CROSS JOIN e CROSS JOIN f WHERE e.p = f.p AND f.p = a.id',
    'SELECT * FROM a, e, f WHERE a.id = e.p AND e.p = f.p AND f.p = 2',
    'SELECT * FROM a CROSS JOIN e ON e.p = a.x LEFT JOIN f ON f.p = e.p AND f.p = 2',
    'SELECT * FROM a LEFT JOIN e ON e.p = a.x JOIN f ON f.p = e.p AND e.p = 2',
    'SELECT * FROM e, f WHERE e.p = f.p AND e.p = e.q',
    'SELECT * FROM e, f, e AS g WHERE e.p = f.p AND f.p = g.p AND g.p = f.q',
    // A rowid has no collation, so that its value settles the order by a column that equals it only where one is named.
    'SELECT * FROM a, e WHERE a.id = 2 AND e.p = a.id ORDER BY e.p',
    'SELECT * FROM a, e WHERE a.id = 2 COLLATE binary AND e.p = a.id ORDER BY e.p',
    'SELECT * FROM a, e WHERE a.id IS 2 AND e.r = a.id ORDER BY e.r, e.q',
    'SELECT * FROM a, e WHERE a.id = 2 ORDER BY a.id, e.q',
    'SELECT * FROM e, f WHERE e.p = 2 AND f.p = e.p ORDER BY f.p',
  ],
};

// Each way has every column of the table equal to something, and SQLite takes the place of a column in the table for
// one of its counts.
const equalInAll = {
  name: 'rows that are equal in all columns, without rowids',
  setup: [
    'CREATE TABLE w(a REAL NOT NULL, b ANY, c BLOB, d BLOB, f TEXT UNIQUE, PRIMARY KEY (c DESC, a DESC, b, d)) '
      + 'WITHOUT ROWID',
    'CREATE INDEX wd ON w(d, f DESC)',
    "INSERT INTO w VALUES (1, 2, 'c', 3, 'f'), (2, 2, 'c', 3, 'g')",
    ...writeStatistics([
      ['w', 'wd', '20 18 17 sz=260'], ['w', 'w', '1 1 1 1 1'], ['w', 'sqlite_autoindex_w_1', '1 1'],
    ]),
  ],
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    `SELECT 1 FROM w NATURAL ${join} w AS x`,
    `SELECT x.a FROM w NATURAL ${join} w AS x`,
    `SELECT x.a FROM w ${join} w AS x USING (a, c, d)`,
    `SELECT x.a FROM w ${join} w AS x USING (f, d)`,
    `SELECT x.a FROM w ${join} w AS x USING (d, f, c, a)`,
    `SELECT x.a FROM w ${join} w AS x USING (d, c, a, b)`,
  ]),
};

const failing = {
  name: 'conditions that fail in a loop of a join',
  setup: smallTables,
  statements: joinWords.flatMap((join) => [
    `SELECT a.id FROM a ${join} b ON a.x = b.x AND abs(b.id - 9223372036854775807 - 2)`,
    `SELECT a.id FROM a ${join} b ON a.x = b.x WHERE abs(a.id - 9223372036854775807 - 2)`,
    `SELECT a.id FROM a ${join} empty ON abs(a.id - 9223372036854775807 - 2)`,
    `SELECT a.id FROM a ${join} empty ON empty.x = abs(-9223372036854775808)`,
    `SELECT a.id FROM a ${join} b ON b.id = 99 AND abs(-9223372036854775808)`,
    `SELECT a.id FROM a ${join} b ON b.x = abs(-9223372036854775808) AND a.id = 99`,
    `SELECT a.id FROM a ${join} b ON b.x = 1 AND b.id = json_extract('[', a.y)`,
    // An empty table can end the loops before anything fails in one of them.
    `SELECT a.id FROM a ${join} b ON json_extract('[', a.id) CROSS JOIN empty`,
    `SELECT a.id FROM a ${join} b ON json_extract('[', a.id) CROSS JOIN empty ON empty.x = a.id`,
    `SELECT a.id FROM a CROSS JOIN b ON json_extract('[', a.id) ${join} empty ON empty.id = a.id`,
    // In the ON of a LEFT JOIN no constant is computed ahead of its place, and none decides an OR alone.
    `SELECT * FROM empty ${join} b ON abs(-9223372036854775807 - 1) COLLATE rtrim NOT GLOB empty.x`,
    `SELECT a.id FROM a ${join} b ON 1 NOT IN (NULL, json_extract('[', a.id) NOT IN (), b.x)`,
    // Where it is made an inner join, SQLite does not see that in the lists of its ON.
    `SELECT a.id FROM a ${join} b ON 1 NOT IN (NULL, json_extract('[', a.id) NOT IN (), b.x) WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON (json_extract('[', a.id) NOT IN (), 2) > (0, 1) WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON 1 BETWEEN 0 AND (json_extract('[', a.id) NOT IN ()) WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON (json_extract('[', a.id) NOT IN ()) BETWEEN 0 AND 1 WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON CASE a.x WHEN json_extract('[', a.id) NOT IN () THEN 1 END WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON CASE json_extract('[', a.id) NOT IN () WHEN 1 THEN 1 END WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON max(1, json_extract('[', a.id) NOT IN ()) WHERE b.id`,
    `SELECT a.id FROM a ${join} b ON json_extract('[', a.id) OR 1`,
    `SELECT a.id FROM a ${join} b ON 1 OR json_extract('[', a.id)`,
    `SELECT a.id FROM a ${join} b ON 1 OR (a.x COLLATE nosuch = 1)`,
    `SELECT a.id, b.x FROM a ${join} b ON b.id = (1 OR (a.x, 1))`,
    `SELECT a.id FROM a ${join} b ON b.id = (0 AND json_extract('[', a.id))`,
  ]),
};

const everyName = (count) => Array.from({ length: count }, (_, i) => `one AS t${i}`);

const manyTables = {
  name: 'as many tables as a join can have',
  setup: ['CREATE TABLE one(a INTEGER PRIMARY KEY, b)', 'INSERT INTO one VALUES (1, 1)'],
  statements: [63, 64, 65].flatMap((count) => {
    const names = everyName(count);
    const chained = names.slice(1).map((name, i) => `${name} ON t${i + 1}.a = t${i}.b`);

    return [
      `SELECT t0.a FROM ${names[0]} CROSS JOIN ${chained.join(' CROSS JOIN ')}`,
      `SELECT t0.a, t${count - 1}.b FROM ${names[0]} LEFT JOIN ${chained.join(' LEFT JOIN ')}`,
      `SELECT t0.a FROM ${names[0]} LEFT JOIN ${chained.join(' LEFT JOIN ')} WHERE t${count - 1}.b = 1`,
    ];
  }),
};

const counted = [
  { name: 'without statistics', rows: [] },
  { name: 'with a large table inside', rows: [['p', 'pb', '100 10'], ['q', 'qb', '1000000 1000']] },
  { name: 'with a large table outside', rows: [['p', 'pb', '1000000 5'], ['q', 'qb', '50 50']] },
  {
    name: 'with a key that finds little',
    rows: [['p', 'pb', '10000 10000'], ['q', 'qb', '10000 1'], ['q', 'qc', '10000 9000 2']],
  },
  { name: 'with tables that have no index in them', rows: [['p', null, '3'], ['q', null, '900000']] },
].map(({ name, rows }) => ({
  name: `joins ${name}`,
  setup: [
    'CREATE TABLE p(a INTEGER PRIMARY KEY, b, c)',
    'CREATE INDEX pb ON p(b)',
    'CREATE TABLE q(a INTEGER PRIMARY KEY, b, c, d)',
    'CREATE INDEX qb ON q(b)',
    'CREATE INDEX qc ON q(c, d)',
    fillByPlace('p', 20, (i) => [i, i % 7, i % 3]),
    fillByPlace('q', 30, (i) => [i, i % 5, i % 4, i % 6]),
    ...writeStatistics(rows),
  ],
  statements: [
    'p.b = q.b', 'p.a = q.a', 'p.b = q.a', 'p.a = q.b', 'p.b = q.c AND p.c = q.d', 'p.b = q.b AND q.c = 1',
    'p.b = q.c AND q.d > 2', 'p.b = 3', 'p.b = 3 AND q.b = 2', 'p.c = q.d', 'p.b = q.b AND p.a < 5',
    'p.b = q.b AND q.a IN (1, 2, 3)', 'p.b > q.b AND p.a = 5',
  ].flatMap((condition) => [
    `SELECT * FROM p, q WHERE ${condition}`,
    `SELECT p.a, q.b FROM q, p WHERE ${condition} ORDER BY q.b, p.a`,
    `SELECT * FROM p LEFT JOIN q ON ${condition}`,
    `SELECT p.a FROM p, q, p AS r WHERE ${condition} AND r.b = q.d ORDER BY p.a LIMIT 7`,
  ]),
}));

// The longer the pattern of an operator is, the fewer rows SQLite expects, so that its table can come first. A call by
// the name of the function lowers nothing, and the ] behind a class counts as a character. whereLoopOutputAdjust and
// exprNodePatternLengthEst in where.c.
const patterns = {
  name: 'the length of a pattern',
  setup: [
    'CREATE TABLE t(a, b, c)',
    'CREATE TABLE u(a, b, c)',
    "INSERT INTO t VALUES ('abcde', 1, 1), ('ABCDE', 2, 2), ('x', 3, 3)",
    "INSERT INTO u VALUES (1, 'abc', 1), (2, 'ABC', 2), (3, 'y', 3)",
  ],
  statements: [
    "like('abcde', t.a)", "t.a LIKE 'abcde'", "t.a LIKE '%abcde'", "t.a LIKE '_%_'", "t.a LIKE 'ab%'",
    "glob('abcde', t.a)", "t.a GLOB 'abcde'", "t.a GLOB '[a][b][c][d][e]'", "t.a GLOB '[a-c]*'", "t.a GLOB '[]]*'",
    "t.a GLOB '[a'", "t.a GLOB '*?*'", "t.a LIKE '[a]'", "t.a NOT LIKE 'abcde'", "t.a LIKE 'abcde' ESCAPE 'x'",
    "t.a LIKE 'ab' || 'cde'", "likely(t.a LIKE 'abcde')",
  ].flatMap((condition) => ["u.b LIKE 'abc'", "u.b GLOB 'abc'", "like('abc', u.b)", 'u.b = 5'].flatMap((other) => [
    `SELECT * FROM u, t WHERE ${condition} AND ${other}`,
    `SELECT * FROM t, u WHERE ${condition} AND ${other}`,
  ])),
};

// Each bound of a BETWEEN takes the stated chance, but what SQLite says of it for the other table does not, since it
// stood before. exprAnalyze and markTermAsChild in whereexpr.c.
const statedChances = {
  name: 'the chance of a BETWEEN of two tables',
  setup: [
    'CREATE TABLE t(a, b)',
    'CREATE INDEX ta ON t(a)',
    'CREATE TABLE u(b, c, d)',
    'CREATE INDEX ub ON u(b)',
    'CREATE INDEX uc ON u(c)',
    'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3), (4, 4)',
    'INSERT INTO u VALUES (1, 2, 1), (2, 4, 2), (3, 3, 3), (4, 1, 4)',
  ],
  statements: ['t.a BETWEEN u.b AND u.c', 't.a >= u.b AND t.a <= u.c', 'u.b BETWEEN t.a AND t.b', 't.a > u.b'].flatMap(
    (condition) => [
      condition, `likely(${condition})`, `unlikely(${condition})`,
      ...['0.5', '0.01', '0.0001'].map((chance) => `likelihood(${condition}, ${chance})`),
    ],
  ).flatMap((condition) => ['', ' AND t.b = 1', ' AND u.d = 1', ' AND t.b > 1', ' AND u.d > 1'].flatMap((other) => [
    `SELECT * FROM t, u WHERE ${condition}${other}`,
    `SELECT * FROM u, t WHERE ${condition}${other}`,
  ])),
};

// The row of NULLs of a LEFT JOIN has the value of an expression of the index too, for which SQLite needs no column
// that it drops from an AND or OR.
const simplifiedEntries = {
  name: 'an AND or OR with a constant side in the index of a LEFT JOIN',
  setup: [
    'CREATE TABLE u(a)',
    'CREATE TABLE t(a, b)',
    'CREATE INDEX ti ON t(a, (b OR 1))',
    'CREATE INDEX tj ON t(a, (0 AND b))',
    'CREATE INDEX tk ON t(a, (b OR 0))',
    'INSERT INTO u VALUES (1), (2), (3)',
    'INSERT INTO t VALUES (1, 0), (2, NULL)',
  ],
  statements: [['ti', 't.b OR 1'], ['tj', '0 AND t.b'], ['tk', 't.b OR 0']].flatMap(([index, value]) => [
    `SELECT ${value} FROM u LEFT JOIN t INDEXED BY ${index} ON t.a = u.a`,
    `SELECT ${value} FROM u LEFT JOIN t ON t.a = u.a`,
    `SELECT u.a FROM u LEFT JOIN t INDEXED BY ${index} ON t.a = u.a AND (${value})`,
    `SELECT u.a, NOT (${value}) FROM u JOIN t INDEXED BY ${index} ON t.a = u.a`,
  ]),
};

// The ON of a LEFT JOIN computes an OR as it stands, so an index covers the table only where the row of NULLs finds
// each column in it too. EP_OuterON in sqlite3ExprSimplifiedAndOr in expr.c.
const wholeEntries = {
  name: 'an OR with a constant side in the ON of a LEFT JOIN',
  setup: [
    'CREATE TABLE a(x)',
    'CREATE TABLE t(a, b)',
    'CREATE INDEX i ON t((b OR 1))',
    'CREATE TABLE u(a, b)',
    'CREATE INDEX j ON u((likely(a)), b, (a OR 1))',
    'INSERT INTO a VALUES (0), (1), (2), (NULL)',
    'INSERT INTO t VALUES (1, 0), (2, NULL), (3, 5)',
    'INSERT INTO u VALUES (1, 0), (0, NULL), (NULL, 5)',
  ],
  statements: [
    ...['LEFT JOIN', 'JOIN'].flatMap((join) => [
      't.b OR 1', '(t.b OR 1) = a.x', '(t.b OR 1) >= a.x', '(t.b OR 1) IS a.x', '(t.b OR 1) IS NOT a.x',
      '(t.b OR 1) IN (a.x, 2)', '(t.b OR 1) NOT IN (a.x, 2)',
    ].flatMap((condition) => [
      `SELECT a.x FROM a ${join} t ON ${condition}`,
      `SELECT a.x, (t.b OR 1) FROM a ${join} t ON ${condition}`,
    ])),
    'SELECT a.x, (t.b OR 1) FROM a LEFT JOIN t',
    'SELECT a.x FROM a LEFT JOIN u ON (u.a OR 1) = a.x AND likely(u.a) = a.x',
    'SELECT a.x FROM a LEFT JOIN u ON +(u.a OR 1) = a.x AND likely(u.a) IN (a.x, 1)',
  ],
};

// In a list of the ON, an OR is computed as it stands even once the LEFT JOIN is an inner one, and is still the
// expression of an index. Only a + of the statement makes another expression of it. unsetJoinExpr in select.c.
const formerLists = {
  name: 'an OR with a constant side in a list of a LEFT JOIN that WHERE makes inner',
  setup: [
    'CREATE TABLE p(a, b, c)',
    'CREATE INDEX i ON p((b OR 1), a)',
    'CREATE INDEX n ON p((b OR +1), a)',
    'CREATE TABLE q(a, b, c)',
    'CREATE INDEX j ON q((b OR 1), a)',
    'CREATE INDEX k ON q((a NOT IN ((b OR 1), 7)), a)',
    'CREATE INDEX l ON q((0 AND b), a)',
    'INSERT INTO p VALUES (1, 2, 3), (0, NULL, 5), (1, 0, 1)',
    'INSERT INTO q VALUES (1, 2, 3), (0, NULL, 5), (1, 0, 1)',
  ],
  statements: [
    ...[
      'q.a BETWEEN (p.b OR 1) AND q.c', 'q.a IN ((p.b OR 1), 7)', '(p.b OR 1, q.a) >= (1, p.a)',
      'q.a = CASE WHEN (p.b OR 1) THEN 1 END', 'q.a BETWEEN (p.b OR +1) AND q.c', 'q.a IN ((p.b OR +1), 7)',
    ].flatMap((condition) => ['LEFT JOIN', 'JOIN'].flatMap((join) => [
      `SELECT p.b FROM p ${join} q ON ${condition} WHERE q.a = 1`,
      ...['i', 'n'].map((index) => `SELECT p.a FROM p INDEXED BY ${index} ${join} q ON ${condition} WHERE q.a = 1`),
    ])),
    ...[
      ['j', 'q.a IN ((q.b OR 1), 7)'], ['j', 'q.a BETWEEN (q.b OR 1) AND 7'], ['j', '(q.b OR 1, q.a) > (0, p.a)'],
      ['j', 'q.a IN ((q.b OR 2), 7)'], ['k', 'q.a NOT IN ((q.b OR 1), 7)'], ['k', 'NOT q.a IN ((q.b OR 1), 7)'],
      ['l', 'q.a IN ((0 AND q.b), 1)'],
    ].map(([index, condition]) => `SELECT p.a FROM p LEFT JOIN q INDEXED BY ${index} ON ${condition} WHERE q.a = 1`),
  ],
};

// The value that an alias brings into the ON of a LEFT JOIN is no part of that ON to SQLite. A condition that is one
// alone holds the rows without a match too, as WHERE does, and can name a source to its right. Its numbers decide an
// AND or an OR. But no search of a source to the left rests on one that is left of an OR of the ON. resolveAlias in
// resolve.c and exprAnalyze in whereexpr.c.
const aliases = {
  name: 'an alias in the ON of a LEFT JOIN',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
    'CREATE INDEX tb ON t(b)',
    'CREATE TABLE u(x, y)',
    'CREATE INDEX ux ON u(x)',
    'CREATE INDEX ue ON u((y + 1), x)',
    'CREATE INDEX uo ON u((x OR 1), y)',
    'CREATE INDEX uf ON u(x) WHERE y > 10',
    'CREATE TABLE v(p INTEGER PRIMARY KEY, q NOT NULL)',
    'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, NULL, 0)',
    'INSERT INTO u VALUES (1, 10), (2, 20), (0, 30)',
    'INSERT INTO v VALUES (1, 1), (2, 0), (5, 7)',
  ],
  statements: [
    ...[
      ['u.x = t.a', 'n'], ['u.x = t.a', 'n COLLATE nocase'], ['u.x = t.a', 'likely(n)'], ['u.x = t.a', '+n'],
      ['u.x = t.a', 'n = 1'], ['u.x = t.a', 'n OR 0'], ['u.x = t.a', 'n OR n'], ['u.x = t.a', 'n AND u.y > 10'],
      ['u.x = t.a AND t.b = 1', 'n'], ['t.a - 1', 'n AND u.x > 0'], ['u.x > 1', 'n AND u.x = t.a'],
      ['u.x IS NULL', 'u.x = t.a AND n'], ['u.x IN (t.a, 2)', 'n'], ['u.y + 1', 'n = 21'], ['u.y + 1 = 21', 'n'],
      ['t.a IS NULL', 'n OR u.x = t.a'],
      ...['0', '1'].flatMap((number) => [
        'n', 'n AND u.x = t.a', 'n OR u.x = t.a', 'likely(n OR u.x = t.a)', 'n OR 0', `n AND ${FAILING}`,
        `NOT (n AND ${FAILING})`,
      ].map((condition) => [number, condition])),
      [`0 AND ${FAILING}`, 'n IS 0'], [`0 AND ${FAILING}`, `(0 AND ${FAILING}) IS 0`],
    ].map(([value, condition]) => `SELECT ${value} AS n, t.a, u.x FROM t LEFT JOIN u ON ${condition}`),
    ...['n', 'n = t.a', 'n AND (u.x OR 1) = t.a'].map((condition) => (
      `SELECT u.x OR 1 AS n, t.a FROM t LEFT JOIN u INDEXED BY uo ON ${condition}`)),
    ...['v.q IS NULL', 'v.q IS NOT NULL', 'v.p'].flatMap((value) => [
      `SELECT ${value} AS n, t.a, v.p FROM t LEFT JOIN v ON n`,
      `SELECT ${value} AS n, t.a, v.p FROM t LEFT JOIN v ON n AND v.p = t.a`,
      `SELECT ${value} AS n, u.x FROM t LEFT JOIN u ON n LEFT JOIN v ON v.p = t.a`,
      `SELECT ${value} AS n, u.x FROM t LEFT JOIN u ON n AND u.x = t.a LEFT JOIN v ON v.p = u.x`,
    ]),
    ...['n', 'v.p = n', 'v.p = t.a AND n'].flatMap((condition) => ['LEFT JOIN', 'JOIN'].map((join) => (
      `SELECT u.x AS n, u.x, v.q FROM t LEFT JOIN u ON u.x = t.a ${join} v ON ${condition}`))),
    'SELECT v.p AS n FROM t LEFT JOIN u ON n AND 1 LEFT JOIN v ON v.p = t.a',
    ...['t.b > 1', 't.b = 2', '2 = t.b', 't.b BETWEEN 2 AND 3', 't.b IS NOT NULL', 't.b IN (2, 1)', 't.b = t.c'].flatMap(
      (value) => ['n', 'likely(n)', 'n OR m', 'likely(n OR m)', 'n OR (m AND u.x)', '(m OR n) AND u.x'].map(
        (condition) => `SELECT ${value} AS n, 0 AS m, t.a FROM t LEFT JOIN u ON ${condition} LIMIT 1`)),
    ...['x', 'y'].map((column) => (
      `SELECT v.p IS NOT NULL AND t.b LIKE '1%' AS n, t.a, u.${column} FROM t LEFT JOIN u ON 1 LEFT JOIN v ON 1 WHERE n`)),
    "SELECT u.y > 10 AND t.b LIKE '1%' AS n, t.a FROM t LEFT JOIN u ON 1 WHERE n",
    'SELECT t.b = u.x AS n, 0 AS m, t.a, u.x FROM t LEFT JOIN u ON n OR m',
    'SELECT v.p = t.b AS n, 0 AS m, t.a, v.p FROM t LEFT JOIN u ON u.x = t.a LEFT JOIN v ON n OR m',
  ],
};

// The ON of a LEFT JOIN takes no constant out of its place, and once the join is an inner one, no list of the ON does.
// A call behind COLLATE shows it, since SQLite computes it before the loops elsewhere. sqlite3ExprIsConstantNotJoin in
// expr.c.
const constantsOfJoins = {
  name: 'a constant that fails in the ON of a LEFT JOIN without a row',
  setup: ['CREATE TABLE t(a INTEGER PRIMARY KEY)', 'CREATE TABLE u(x)', 'INSERT INTO t VALUES (1)'],
  statements: [
    `u.x IN (1, ${FAILING} COLLATE nocase)`, `u.x BETWEEN 1 AND ${FAILING} COLLATE nocase`,
    `(u.x, 1) = (1, ${FAILING} COLLATE nocase)`, `u.x = CASE t.a WHEN 1 THEN ${FAILING} COLLATE nocase END`,
    `u.x > ${FAILING} COLLATE nocase`,
  ].flatMap((condition) => ['t.a > 5', 't.a > 5 AND u.x'].flatMap((filter) => ['LEFT JOIN', 'JOIN'].map((join) => (
    `SELECT t.a FROM t ${join} u ON ${condition} WHERE ${filter}`)))),
};

// Whether an index covers a table is asked of WHERE and each ON as the statement has them, joined by one AND, and not
// of the terms that SQLite takes from them. whereIsCoveringIndex in where.c.
const wholeConditions = {
  name: 'a whole condition in an index',
  setup: [
    'CREATE TABLE u(x)',
    'CREATE TABLE t(a, b, c, d)',
    'CREATE INDEX i ON t((a AND b), c)',
    'CREATE INDEX j ON t((likely(d)), c)',
    'CREATE INDEX k ON t(c) WHERE a > 1',
    'CREATE INDEX l ON t((d COLLATE nocase), c)',
    'INSERT INTO u VALUES (1), (2)',
    'INSERT INTO t VALUES (1, 1, 1, 0), (2, 1, 2, 1), (3, 0, 3, 1), (4, NULL, 4, NULL)',
  ],
  statements: [
    'SELECT c FROM t WHERE a AND b',
    'SELECT c FROM t INDEXED BY i WHERE a AND b AND c',
    'SELECT c FROM t INDEXED BY i WHERE c AND (a AND b)',
    'SELECT c FROM t INDEXED BY i JOIN u ON a AND b',
    'SELECT c FROM t INDEXED BY i JOIN u ON b WHERE a',
    'SELECT c FROM t INDEXED BY i LEFT JOIN u ON a AND b',
    'SELECT c FROM t WHERE likely(d)',
    'SELECT c FROM t WHERE likely(d) IN ()',
    'SELECT u.x FROM u, t WHERE likely(t.d)',
    'SELECT u.x FROM u, t WHERE likely(t.d) IN ()',
    'SELECT u.x FROM u JOIN t ON likely(t.d)',
    'SELECT u.x FROM u LEFT JOIN t ON likely(t.d)',
    'SELECT c FROM t WHERE d COLLATE nocase',
    'SELECT c FROM t INDEXED BY l WHERE d COLLATE nocase AND c',
    'SELECT c FROM t INDEXED BY k WHERE likely(a > 1)',
    'SELECT c FROM t INDEXED BY k WHERE (0 OR a > 1)',
    'SELECT c FROM t INDEXED BY k WHERE (0 OR a > 1) AND c = 2',
    'SELECT c FROM t INDEXED BY k WHERE a > 1 AND (a > 1 OR c)',
  ],
};

// A NULL test that no row passes becomes false, but what it asks still counts where SQLite tells which terms an entry
// can answer alone, for the cost of an index. TK_ISNULL in exprAnalyze in whereexpr.c.
const settledTests = {
  name: 'a NULL test that no row passes beside an index',
  setup: [
    'CREATE TABLE u(x)',
    'CREATE TABLE t(a NOT NULL, b, c, PRIMARY KEY(c)) WITHOUT ROWID',
    'CREATE INDEX i ON t((c))',
    'CREATE INDEX j ON t(c, a DESC, (typeof(a)))',
    'INSERT INTO u VALUES (1), (2)',
    'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
  ],
  statements: [
    't.a COLLATE nocase IS NULL', '(t.a COLLATE nocase IS NULL OR t.c = 1)', 't.c COLLATE nocase IS NULL',
    't.a IS NULL',
  ].flatMap((condition) => [
    `SELECT t.a FROM u, t ON t.c = u.rowid WHERE ${condition}`,
    `SELECT t.a FROM u CROSS JOIN t WHERE ${condition} AND t.c = u.rowid`,
    `SELECT t.a FROM u CROSS JOIN t WHERE t.c = u.rowid AND ${condition}`,
    `SELECT t.b FROM t INDEXED BY i WHERE ${condition} AND t.c > 1`,
    `SELECT t.b FROM t INDEXED BY j WHERE ${condition} AND t.c > 1`,
  ]),
};

// An empty table ends the whole join where its loop begins, whichever bounds the loop has. addrHalt in wherecode.c.
const endedJoins = {
  name: 'an empty table inside of a join',
  setup: [
    'CREATE TABLE a(x)',
    "INSERT INTO a VALUES ('1'), ('[')",
    'CREATE TABLE e(id INTEGER PRIMARY KEY, y)',
    'CREATE INDEX ey ON e(y)',
  ],
  statements: ['CROSS JOIN', 'LEFT JOIN'].flatMap((join) => [
    'e.id < 5', 'e.id <= 5', 'e.id > 5', 'e.id > 1 AND e.id < 5', 'e.id = 5', 'e.id IN (1, 5)', 'e.y < 5',
    'e.y = 5', '1',
  ].flatMap((condition) => [
    `SELECT * FROM a ${join} e ON ${condition} WHERE json(a.x) IS NOT NULL`,
    `SELECT * FROM a ${join} e ON ${condition} WHERE json(a.x) IS NOT NULL ORDER BY e.id DESC`,
  ])),
};

// Of the bounds that an inner loop has, SQLite passes over the mark of the rowid alone that the loop starts from, so an
// index that holds the value with its mark gives every other one. sqlite3WhereCodeOneLoopStart in wherecode.c.
const markedBounds = {
  name: 'bounds with a mark that an index holds',
  setup: [
    'CREATE TABLE a(x, y)',
    'CREATE INDEX plain ON a(y, (abs(x)))',
    'CREATE INDEX marked ON a(y, (likely(x)))',
    'CREATE INDEX collated ON a(y, (x COLLATE nocase))',
    'INSERT INTO a VALUES (-1, 1), (2, 2), (4, 3), (NULL, 4)',
    'CREATE TABLE b(id INTEGER PRIMARY KEY, z)',
    'CREATE INDEX bz ON b(z)',
    'INSERT INTO b VALUES (1, 1), (2, 2), (3, 3), (4, 4), (5, 5)',
  ],
  statements: ['OFF', 'ON'].flatMap((isReversed) => [
    `PRAGMA reverse_unordered_selects = ${isReversed}`,
    ...[
      ['plain', 'abs(a.x)'], ['plain', 'likely(abs(a.x))'], ['plain', 'abs(a.x) COLLATE nocase'],
      ['marked', 'a.x'], ['marked', 'likely(a.x)'], ['marked', 'unlikely(likely(a.x))'],
      ['collated', 'a.x COLLATE nocase'], ['collated', 'likely(a.x COLLATE nocase)'],
    ].flatMap(([index, value]) => [
      ...['>', '>=', '<', '<=', '=', 'IS', 'IN'].flatMap((operator) => ['b.id', 'b.z'].map((column) =>
        `${column} ${operator} ${operator === 'IN' ? `(${value}, 9)` : value}`)),
      `b.id >= ${value} AND b.id < 5`,
      `b.id > 1 AND b.id <= ${value}`,
      `(b.id, b.z) >= (${value}, 2)`,
      `(b.id, b.z) <= (${value}, 2)`,
    ].map((condition) => `SELECT b.id FROM a INDEXED BY ${index} CROSS JOIN b WHERE ${condition}`)),
  ]),
};

const topics = [
  innerJoins, joinForms, leftJoins, madeInner, unread, chains, ...stars, starOfSides, orders, rowValues, selfJoins,
  keyed, keysBehindUnique, specialIndexes, equivalences, equalInAll, failing, manyTables, ...counted, patterns,
  statedChances, simplifiedEntries, wholeEntries, formerLists, aliases, constantsOfJoins, wholeConditions, settledTests,
  endedJoins, markedBounds,
];

export const plannerJoinCases = createPlannerCases(topics);
