import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING, writeStatistics } from '../../planner/sql-parts.mjs';

// Joins over columns without an index, for which SQLite fills one as the statement runs. The order of the rows shows
// what its entries hold behind the key.

const joinWords = ['JOIN', 'LEFT JOIN', 'CROSS JOIN'];

const values = [
  'NULL', '1', '2', '2.0', '3', "'1'", "'2'", "'a'", "'A'", "'a '", "x'61'", "'10'", '10', "''", '-1',
  '9007199254740993',
];

const fill = (table, columns) => `INSERT INTO ${table} VALUES ${
  values.map((_, i) => `(${columns.map((step) => values[(i * step + step) % values.length]).join(', ')})`).join(', ')}`;

const typedSetup = [
  'CREATE TABLE l(a, b, c)',
  'CREATE TABLE r(n, i INT, t TEXT, f REAL, o TEXT COLLATE nocase, s COLLATE rtrim, z)',
  fill('l', [1, 3, 5]),
  fill('r', [1, 3, 5, 7, 9, 11, 13]),
];

const typedColumns = ['r.n', 'r.i', 'r.t', 'r.f', 'r.o', 'r.s'];

const keys = {
  name: 'an automatic index over a column of each type',
  setup: typedSetup,
  statements: typedColumns.flatMap((column) => joinWords.flatMap((join) => [
    `SELECT l.rowid, r.rowid FROM l ${join} r ON ${column} = l.a`,
    `SELECT l.a, r.z FROM l ${join} r ON l.b = ${column}`,
    `SELECT l.a, ${column} FROM l ${join} r ON ${column} IS l.a`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = +l.a`,
    `SELECT l.a, r.z FROM l ${join} r ON +${column} = l.a`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = l.a COLLATE nocase`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} COLLATE rtrim = l.a`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = CAST(l.a AS TEXT)`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = CAST(l.a AS INT)`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = l.a AND ${column} = l.b`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} > l.a`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} IN (l.a, l.b)`,
  ])),
};

const conditions = {
  name: 'an automatic index beside other conditions',
  setup: typedSetup,
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    'r.n = l.a AND r.i = l.b', 'r.i = l.b AND r.n = l.a', 'r.n = l.a AND r.i = l.b AND r.t = l.c',
    'r.n = l.a AND r.z > 1', 'r.n = l.a AND r.z IS NULL', 'r.n = l.a AND r.z = 2', 'r.n = l.a AND r.i > l.b',
    'r.n = l.a AND r.n > 1', 'r.n = l.a AND r.rowid > 3', 'r.n = l.a AND r.rowid = l.rowid', 'r.n = 2',
    'r.n = 2 AND r.i = 3', 'r.n = l.a AND l.b > 1', 'r.n = l.a AND (r.i = 1 OR r.i = l.b)', 'r.n = l.a OR r.i = l.b',
    '(r.n, r.i) = (l.a, l.b)', '(r.n, r.i) > (l.a, l.b)', 'r.n = l.a AND r.i BETWEEN 1 AND 5',
    "r.n = l.a AND r.t LIKE 'a%'", 'r.n = l.a AND r.i IN (1, 2)', 'r.n = r.i AND r.z = l.a', 'r.n = l.a + r.i',
    'r.n = l.a AND ? IS NULL', 'r.n = ?', 'r.n = l.a AND 0', 'r.n = l.a AND 1', 'r.n = NULL', 'r.n IS NULL',
    'r.n IS NULL AND r.i = l.a', "r.n = l.a AND typeof(r.z) = 'text'", 'likely(r.n = l.a)',
    'r.n = likely(l.a) AND unlikely(r.i > 1)', 'r.n = l.a AND r.n = l.a',
  ].flatMap((condition) => [
    `SELECT l.rowid, r.rowid FROM l ${join} r ON ${condition}`,
    `SELECT l.a, r.z, r.t FROM l ${join} r ON ${condition} WHERE l.c > 1`,
    `SELECT l.a, r.z, r.t FROM l ${join} r ON ${condition} WHERE r.f IS NOT NULL`,
    `SELECT l.a, r.z, r.t FROM l ${join} r ON l.c = r.f WHERE ${condition}`,
    `SELECT count(*), max(r.z) FROM l ${join} r ON ${condition}`,
  ])),
};

const forms = {
  name: 'a query of each form over an automatic index',
  setup: [
    ...typedSetup,
    'CREATE TABLE empty(a, b)',
    'CREATE TABLE one(a, b)',
    'INSERT INTO one VALUES (2, 1)',
  ],
  statements: [
    ...joinWords.flatMap((join) => [
      `SELECT l.a, r.z FROM l ${join} r ON r.n = l.a ORDER BY r.n`,
      `SELECT l.a, r.z FROM l ${join} r ON r.n = l.a ORDER BY l.rowid, r.n DESC`,
      `SELECT l.a, r.z FROM l ${join} r ON r.n = l.a ORDER BY l.rowid, r.rowid`,
      `SELECT l.a, r.z FROM l ${join} r ON r.n = l.a ORDER BY r.z LIMIT 3`,
      `SELECT l.a, r.z FROM l ${join} r ON r.n = l.a LIMIT 4 OFFSET 2`,
      `SELECT DISTINCT r.n FROM l ${join} r ON r.n = l.a`,
      `SELECT DISTINCT l.a FROM l ${join} r ON r.n = l.a`,
      `SELECT r.n, count(*) FROM l ${join} r ON r.n = l.a GROUP BY r.n`,
      `SELECT l.a, max(r.z) FROM l ${join} r ON r.n = l.a GROUP BY l.a HAVING count(*) > 1`,
      `SELECT * FROM l ${join} r ON r.n = l.a`,
      `SELECT * FROM l ${join} empty ON empty.a = l.a`,
      `SELECT * FROM empty ${join} l ON empty.a = l.a`,
      `SELECT * FROM l ${join} one ON one.a = l.a`,
      `SELECT * FROM one ${join} l ON one.a = l.a`,
      `SELECT l.a, x.z, y.z FROM l ${join} r AS x ON x.n = l.a ${join} r AS y ON y.i = x.i`,
      `SELECT l.a, x.z, y.z FROM l ${join} r AS x ON x.n = l.a ${join} r AS y ON y.i = l.b AND y.z = x.z`,
      `SELECT l.a, x.z, empty.b FROM l ${join} r AS x ON x.n = l.a ${join} empty ON empty.a = x.i`,
      `SELECT l.a, empty.b, x.z FROM l ${join} empty ON empty.a = l.a ${join} r AS x ON x.n = l.a`,
      `SELECT l.a, empty.b, x.z FROM l ${join} empty ON empty.a = l.a ${join} r AS x ON x.n = empty.b`,
      `SELECT x.a, y.a FROM l AS x ${join} l AS y ON x.a = y.b`,
      `SELECT x.a, y.a FROM l AS x ${join} l AS y USING (a, b)`,
      `SELECT x.a, y.a FROM l AS x NATURAL ${join} l AS y`,
      `SELECT l.a, r.z FROM l ${join} r NOT INDEXED ON r.n = l.a`,
      `SELECT l.a FROM l ${join} r ON r.n = l.a WHERE r.z IS NULL`,
    ]),
    'SELECT x.a FROM l AS x, l AS y, l AS z WHERE x.a = y.b AND y.c = z.a',
    'SELECT x.a FROM l AS x, l AS y, l AS z WHERE x.a = y.b AND x.a = z.a',
    'SELECT x.a FROM l AS x LEFT JOIN l AS y ON x.a = y.b LEFT JOIN l AS z ON z.a = coalesce(y.b, x.c)',
    'SELECT x.a FROM l AS x JOIN one ON one.a = 2 JOIN l AS z ON z.a = x.b AND z.b = one.b',
    'SELECT x.a, y.c FROM one CROSS JOIN l AS x LEFT JOIN l AS y ON y.a = x.a AND y.b = one.b',
  ],
};

// An index is filled for a table only where none that it has begins with the column, and where one that holds it
// further back finds many rows.
const heldSetup = [
  'CREATE TABLE p(a, b, c)',
  'CREATE TABLE q(a, b, c, d)',
  'CREATE INDEX qab ON q(a, b)',
  'CREATE INDEX qc ON q(c) WHERE d > 1',
  'CREATE INDEX qd ON q(d COLLATE nocase)',
  `INSERT INTO p VALUES ${Array.from({ length: 12 }, (_, i) => `(${i}, ${i % 5}, ${i % 3})`).join(', ')}`,
  `INSERT INTO q VALUES ${Array.from({ length: 24 }, (_, i) => `(${i % 7}, ${i % 6}, ${i % 4}, ${i % 5})`).join(', ')}`,
];

const held = [
  { name: 'without statistics', rows: [] },
  {
    name: 'with a key that finds little',
    rows: [['p', null, '50'], ['q', 'qab', '100000 1000 2'], ['q', 'qd', '100000 4']],
  },
  {
    name: 'with a key that finds much',
    rows: [['p', null, '50'], ['q', 'qab', '100000 9000 500'], ['q', 'qd', '100000 9000']],
  },
  { name: 'with small tables', rows: [['p', null, '2'], ['q', 'qab', '4 2 1']] },
  { name: 'with a large table outside', rows: [['p', null, '4000000'], ['q', 'qab', '20 5 2']] },
].map(({ name, rows }) => ({
  name: `an automatic index beside the indexes of a table ${name}`,
  setup: [...heldSetup, ...writeStatistics(rows)],
  statements: joinWords.flatMap((join) => [
    'q.a = p.a', 'q.b = p.a', 'q.c = p.a', 'q.d = p.a', 'q.b = p.a AND q.a = p.b', 'q.b = p.a AND q.a = 3',
    'q.b = p.a AND q.c = p.b', 'q.b = p.a AND q.a > p.b', 'q.b = p.a AND q.a IN (1, 2)', 'q.c = p.a AND q.d > 1',
    'q.c = p.a AND q.d = p.b', 'q.b = p.a AND q.rowid < 9', 'q.d = p.a COLLATE nocase',
    'q.b = p.a AND q.a IS NOT NULL',
  ].flatMap((condition) => [
    `SELECT p.a, q.b FROM p ${join} q ON ${condition}`,
    `SELECT p.a, q.b FROM q ${join} p ON ${condition}`,
    `SELECT p.a, q.b FROM p ${join} q ON ${condition} ORDER BY p.a, q.b DESC`,
    `SELECT p.a, q.b, x.c FROM p ${join} q ON ${condition} ${join} p AS x ON x.b = q.c`,
  ])),
}));

const keyed = {
  name: 'an automatic index over a table WITHOUT ROWID',
  setup: [
    'CREATE TABLE p(a, b)',
    'CREATE TABLE q(k TEXT COLLATE nocase, a, b, c, PRIMARY KEY (k, a)) WITHOUT ROWID',
    'CREATE TABLE s(a, b, c, PRIMARY KEY (c DESC, a, c)) WITHOUT ROWID',
    "INSERT INTO p VALUES (1, 'x'), (2, 'X'), (3, 'y'), (3, 'Y'), (NULL, 'z')",
    "INSERT INTO q VALUES ('x', 1, 1, 'p'), ('X', 2, 1, 'q'), ('Y', 3, 2, 'r'), ('y', 1, 2, 's'), ('z', 3, NULL, 't')",
    "INSERT INTO s VALUES (1, 'x', 3), (2, 'y', 2), (3, 'x', 1), (1, 'y', 1)",
  ],
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    'q.a = p.a', 'q.b = p.a', 'q.k = p.b', 'q.k = p.b COLLATE binary', 'q.a = p.a AND q.k = p.b COLLATE binary',
    'q.c = p.b', 'q.b = p.a AND q.c > \'p\'', 'q.a = p.a AND q.b = p.a',
  ].flatMap((condition) => [
    `SELECT p.a, q.c FROM p ${join} q ON ${condition}`,
    `SELECT p.a, q.k FROM p ${join} q ON ${condition}`,
    `SELECT * FROM p ${join} q ON ${condition}`,
    `SELECT * FROM p ${join} q ON ${condition} ${join} s ON s.a = q.a`,
    `SELECT s.c, p.b FROM p ${join} q ON ${condition} ${join} s ON s.b = p.b COLLATE nocase`,
  ])),
};

// SQLite tells the columns from the 64th on from each other nowhere here.
const wideColumns = Array.from({ length: 70 }, (_, i) => `c${i}`);

const wide = {
  name: 'an automatic index over a table with more than 64 columns',
  setup: [
    'CREATE TABLE p(a, b)',
    `CREATE TABLE w(${wideColumns.join(', ')})`,
    'CREATE TABLE v(a, b AS (a + 1), c AS (b * 2) STORED, d)',
    'INSERT INTO p VALUES (1, 2), (2, 3), (3, 3), (4, NULL)',
    ...[1, 2, 3, 3].map((value, i) =>
      `INSERT INTO w VALUES (${wideColumns.map((_, place) => (place % 5 === i ? value : place % 4)).join(', ')})`),
    'INSERT INTO v VALUES (1, 5), (2, 6), (2, 7), (NULL, 8)',
  ],
  statements: ['JOIN', 'LEFT JOIN'].flatMap((join) => [
    ...[
      'w.c0 = p.a', 'w.c62 = p.a', 'w.c63 = p.a', 'w.c64 = p.a', 'w.c69 = p.a', 'w.c63 = p.a AND w.c64 = p.b',
      'w.c65 = p.a AND w.c1 = p.b', 'w.c1 = p.a AND w.c65 = p.b AND w.c66 = p.b', 'w.c0 = p.a AND w.c68 > 1',
    ].flatMap((condition) => [
      `SELECT p.a FROM p ${join} w ON ${condition}`,
      `SELECT p.a, w.c5 FROM p ${join} w ON ${condition}`,
      `SELECT p.a, w.c67 FROM p ${join} w ON ${condition}`,
      `SELECT * FROM p ${join} w ON ${condition}`,
    ]),
    ...['v.a = p.a', 'v.b = p.a', 'v.c = p.a', 'v.b = p.a AND v.c > 1', 'v.d = p.a + 4'].flatMap((condition) => [
      `SELECT p.a, v.d FROM p ${join} v ON ${condition}`,
      `SELECT * FROM p ${join} v ON ${condition}`,
      `SELECT p.a, v.b FROM p ${join} v ON ${condition}`,
    ]),
  ]),
};

// A program that runs for each row fills its index each time, since the rows it is of have changed in between.
const programs = {
  name: 'an automatic index in a trigger',
  setup: [
    'CREATE TABLE a(x, y)',
    'CREATE TABLE b(x, y)',
    'CREATE TABLE seen(what, x, y)',
    'CREATE TABLE changed(x)',
    'INSERT INTO a VALUES (1, 1), (2, 2), (2, 3)',
    'INSERT INTO b VALUES (1, 10), (2, 20), (3, 30)',
    `CREATE TRIGGER added AFTER INSERT ON changed BEGIN
      INSERT INTO b VALUES (new.x, new.x * 100);
      INSERT INTO seen SELECT 'added', a.y, b.y FROM a JOIN b ON b.x = a.x;
      INSERT INTO seen SELECT 'left', a.y, b.y FROM a LEFT JOIN b ON b.x = a.x AND b.y > new.x * 10;
      DELETE FROM b WHERE y = new.x * 100;
    END`,
    `CREATE TRIGGER gone BEFORE DELETE ON changed WHEN old.x > 1 BEGIN
      INSERT INTO seen SELECT 'gone', a.y, b.y FROM a, b WHERE b.x = a.x AND a.y = old.x;
    END`,
  ],
  statements: [
    'INSERT INTO changed VALUES (1)',
    'SELECT * FROM seen',
    'INSERT INTO changed VALUES (2), (3), (2)',
    'SELECT * FROM seen',
    'DELETE FROM changed',
    'SELECT * FROM seen',
    'INSERT INTO b SELECT b.x, a.y FROM a JOIN b ON b.x = a.x',
    'SELECT * FROM b',
    'CREATE TABLE made AS SELECT a.x, b.y FROM a JOIN b ON b.x = a.x',
    'SELECT * FROM made',
  ],
};

const failing = {
  name: 'conditions that fail as an automatic index is filled',
  setup: [
    'CREATE TABLE a(x, y)',
    'CREATE TABLE b(x, y)',
    'CREATE TABLE empty(x, y)',
    'INSERT INTO a VALUES (1, 1), (2, 2), (3, 3), (9, 4)',
    "INSERT INTO b VALUES (1, '[1]'), (2, '['), (2, '[3]')",
  ],
  statements: joinWords.flatMap((join) => [
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND json_extract(b.y, '$[0]') > 0`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND b.x < 2 AND json_extract(b.y, '$[0]') > 0`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND json_extract(b.y, '$[0]') > 0 AND b.x < 2`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x WHERE json_extract(b.y, '$[0]') > 0`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND b.y = ${FAILING}`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = ${FAILING}`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND a.x < json_extract('[', a.x)`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = json_extract('[', a.x)`,
    `SELECT a.y FROM a ${join} empty ON empty.x = a.x AND empty.y = ${FAILING}`,
    `SELECT a.y FROM a ${join} empty ON empty.x = json_extract('[', a.x)`,
    `SELECT a.y FROM a ${join} b ON b.x = a.x ${join} empty ON empty.x = json_extract(b.y, '$[0]')`,
  ]),
};

const settings = {
  name: 'automatic indexes that the connection turns off and on',
  setup: typedSetup,
  statements: [
    'PRAGMA automatic_index',
    'SELECT l.a, r.z FROM l JOIN r ON r.n = l.a',
    'PRAGMA automatic_index = OFF',
    'PRAGMA automatic_index',
    'SELECT l.a, r.z FROM l JOIN r ON r.n = l.a',
    'SELECT l.a, r.z FROM l LEFT JOIN r ON r.n = l.a',
    'PRAGMA automatic_index = ON',
    'SELECT l.a, r.z FROM l JOIN r ON r.n = l.a',
    'PRAGMA reverse_unordered_selects = ON',
    'SELECT l.a, r.z FROM l JOIN r ON r.n = l.a',
    'SELECT l.a, r.z FROM l LEFT JOIN r ON r.n = l.a AND r.z > 1',
  ],
};

// What one table gives for its way, such as the place of an ORDER BY in its last index, SQLite leaves to the automatic
// index of the next one.
const leftover = {
  name: 'an automatic index beside a table whose index is in order',
  setup: [
    'CREATE TABLE t(a, b)',
    'CREATE INDEX ta ON t(a)',
    'CREATE INDEX tb ON t(b)',
    'CREATE TABLE u(a, b, c)',
    'CREATE INDEX ub ON u(b)',
    `INSERT INTO t VALUES ${Array.from({ length: 9 }, (_, i) => `(${i % 4}, ${i % 5})`).join(', ')}`,
    `INSERT INTO u VALUES ${Array.from({ length: 9 }, (_, i) => `(${i % 3}, ${i % 4}, ${i % 5})`).join(', ')}`,
  ],
  statements: ['t, u', 'u, t', 't CROSS JOIN u', 't LEFT JOIN u'].flatMap((tables) => [
    'u.a = t.a', 'u.a = t.b', 'u.c = t.a', 'u.c = t.b AND t.a = 1', 'u.c = t.b AND u.b = 2', 'u.a = t.a AND u.c = t.b',
    't.a = 1 OR t.b = u.a', 'u.c = t.b AND (u.a = 1 OR u.b = 2)',
  ].flatMap((condition) => ['1', 't.a', 't.b, u.b', 'u.b', 'u.a, t.a'].flatMap((order) => [
    `SELECT t.a, t.b, u.a, u.c FROM ${tables} WHERE ${condition}`,
    `SELECT t.a, t.b, u.a, u.c FROM ${tables} WHERE ${condition} ORDER BY ${order}`,
  ]))),
};

const topics = [
  keys, conditions, forms, ...held, keyed, wide, programs, failing, settings, leftover,
];

export const plannerAutomaticIndexCases = createPlannerCases(92000, topics);
