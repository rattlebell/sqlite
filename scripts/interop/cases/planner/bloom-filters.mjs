import { createPlannerCases } from '../../planner/sessions.mjs';
import { joinWords } from '../../planner/joined-tables.mjs';
import { FAILING, fillByPlace, fillFrom, typedValues, writeStatistics } from '../../planner/sql-parts.mjs';

// Joins whose inner loop asks a Bloom filter before it looks for a key. SQLite takes one where the statistics give the
// loops around it more rows than the inner table has, and where a condition over that table alone leaves rows out.

const values = [...typedValues, "'x'", '2.5', '-0.0', "'3.0'"];

const typedColumns = ['n', 'i', 't', 'f', 'o', 's'];

// Every index of r has one row for a value, so that SQLite takes it, and l comes first with its many rows.
const typedSetup = [
  'CREATE TABLE l(a, b, c)',
  'CREATE TABLE r(n, i INT, t TEXT, f REAL, o TEXT COLLATE nocase, s COLLATE rtrim, z)',
  ...typedColumns.map((column) => `CREATE INDEX r${column} ON r(${column})`),
  'CREATE INDEX lost ON r(n, i, t)',
  fillFrom(values, 'l', [1, 3, 7]),
  fillFrom(values, 'r', [1, 3, 7, 9, 11, 13, 17]),
  ...writeStatistics([
    ['l', null, '1000000'], ...typedColumns.map((column) => ['r', `r${column}`, '1000 2']), ['r', 'lost', '1000 2 2 1'],
  ]),
];

const keys = {
  name: 'a Bloom filter over an index of each type',
  setup: typedSetup,
  statements: typedColumns.map((column) => `r.${column}`).flatMap((column) => joinWords.flatMap((join) => [
    `SELECT l.rowid, r.rowid FROM l ${join} r ON ${column} = l.a AND r.z IS NOT NULL`,
    `SELECT l.a, r.z FROM l ${join} r ON l.b = ${column} WHERE r.z > 1`,
    `SELECT l.a, ${column} FROM l ${join} r ON ${column} IS l.a AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = +l.a AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = CAST(l.a AS TEXT) AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = CAST(l.a AS INT) AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = l.a AND ${column} = l.b AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} IN (l.a, l.b) AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} IN (1, 'a', 10) AND r.z > 1`,
    `SELECT l.a, r.z FROM l ${join} r ON ${column} = l.a AND r.z = 2`,
    `SELECT l.a, ${column} FROM l ${join} r ON ${column} = l.a AND ${column} > 1`,
    `SELECT l.a, ${column} FROM l ${join} r ON ${column} = l.a`,
  ])),
};

const rowids = {
  name: 'a Bloom filter over rowids',
  setup: [
    'CREATE TABLE l(a, b)',
    'CREATE TABLE r(id INTEGER PRIMARY KEY, x, y)',
    'CREATE INDEX rx ON r(x)',
    'CREATE TABLE plain(x, y)',
    'CREATE INDEX px ON plain(x)',
    fillFrom(values, 'l', [1, 3]),
    fillByPlace('r', 12, (i) => [i - 1, i % 5, i % 3]),
    'INSERT INTO plain SELECT x, y FROM r',
    ...writeStatistics([['l', null, '1000000'], ['r', 'rx', '100 20'], ['plain', 'px', '100 20']]),
  ],
  statements: joinWords.flatMap((join) => ['r.id', 'plain.rowid'].flatMap((id) =>
  {
    const table = id.split('.')[0];

    return [
      `${id} = l.a AND ${table}.y > 0`, `l.a = ${id} AND ${table}.y > 0`, `${id} = l.a AND ${table}.y = 1`,
      `${id} IS l.a AND ${table}.y > 0`, `${id} = CAST(l.a AS TEXT) AND ${table}.y > 0`,
      `${id} = l.a + 0.5 AND ${table}.y > 0`, `${id} IN (l.a, l.b) AND ${table}.y > 0`,
      `${id} IN (1, 2, 5) AND ${table}.y > 0`, `${id} = l.a AND ${table}.x = l.b AND ${table}.y > 0`,
      `${id} > l.a AND ${table}.y > 0`, `${id} = 3 AND ${table}.y > 0`, `${id} = l.a`,
      `${id} = l.a AND ${table}.y < 0`, `${id} = json_extract('[1]', l.b) AND ${table}.y > 0`,
    ].flatMap((condition) => [
      `SELECT l.rowid, ${id} FROM l ${join} ${table} ON ${condition}`,
      `SELECT l.a, ${table}.x FROM l ${join} ${table} ON ${condition} ORDER BY ${table}.x, l.rowid LIMIT 5`,
      `SELECT count(*), max(${table}.x) FROM l ${join} ${table} WHERE ${condition}`,
    ]);
  })),
};

// Whether the filter is there rests on what the statistics say of each table, and on how much.
const countedSetup = [
  'CREATE TABLE p(a, b, c)',
  'CREATE TABLE q(a, b, c, d)',
  'CREATE INDEX qab ON q(a, b)',
  'CREATE INDEX qd ON q(d)',
  fillByPlace('p', 12, (i) => [i, i % 5, i % 3]),
  fillByPlace('q', 24, (i) => [i % 7, i % 6, i % 4, i % 5]),
];

const counted = [
  { name: 'none', rows: [] },
  { name: 'none for the outer table', rows: [['q', 'qab', '1000 10 2'], ['q', 'qd', '1000 4']] },
  { name: 'none for the inner table', rows: [['p', null, '1000000']] },
  { name: 'as many rows', rows: [['p', null, '1000'], ['q', 'qab', '1000 10 2'], ['q', 'qd', '1000 4']] },
  { name: 'a few rows more', rows: [['p', null, '1100'], ['q', 'qab', '1000 10 2'], ['q', 'qd', '1000 4']] },
  { name: 'few rows inside', rows: [['p', null, '50'], ['q', 'qab', '10 2 1'], ['q', 'qd', '10 2']] },
  { name: 'many rows inside', rows: [['p', null, '9000000'], ['q', 'qab', '30000 9 2'], ['q', 'qd', '30000 4']] },
  { name: 'most rows inside', rows: [['p', null, '900000000'], ['q', 'qab', '80000000 9 2']] },
  { name: 'no rows inside', rows: [['p', null, '100'], ['q', 'qab', '0 0 0']] },
  { name: 'a text without figures', rows: [['p', null, '100000'], ['q', 'qd', 'unordered'], ['q', 'qab', '']] },
  { name: 'no figures at all', rows: [['p', null, ''], ['q', 'qab', '100 10 2'], ['q', 'qd', '100 4']] },
  { name: 'an index out of order', rows: [['p', null, '100000'], ['q', 'qab', '1000 10 2 unordered']] },
  { name: 'only figures of the table', rows: [['p', null, '100000'], ['q', null, '100']] },
].map(({ name, rows }) => ({
  name: `a Bloom filter by statistics: ${name}`,
  setup: [...countedSetup, ...writeStatistics(rows)],
  statements: joinWords.flatMap((join) => [
    'q.a = p.a AND q.c > 1', 'q.a = p.a AND q.b = p.b AND q.c > 1', 'q.a = p.a AND q.b > p.b AND q.c > 1',
    'q.a = p.a AND q.b > 1', 'q.a = p.a AND q.b = 1', 'q.a = p.a AND q.c = 1', 'q.a = p.a AND q.c = p.c',
    'q.d = p.a AND q.c IS NULL', 'q.d = p.a AND q.c IS NOT NULL', 'q.d = p.a AND q.a = 3', 'q.a = p.a AND q.d = 3',
    'q.a = p.a AND likely(q.c > 1)', 'q.a = p.a AND unlikely(q.c > 1)', 'q.a = p.a AND q.c IN (1, 2)',
    'q.a = p.a AND (q.c = 1 OR q.d = 2)', 'q.a = 2 AND q.c > 1', 'q.a = p.a AND q.b IN (1, 2) AND q.c > 1',
    'q.a IN (p.a, 2) AND q.b = p.b AND q.c > 1', 'q.b = p.b AND q.c > 1', 'q.a = p.a AND abs(q.c)',
    "q.a = p.a AND q.c LIKE '1%'", 'q.a = p.a AND q.c <> 1', 'q.a = p.a AND q.c BETWEEN 1 AND 2',
  ].flatMap((condition) => [
    `SELECT p.a, q.b FROM p ${join} q ON ${condition}`,
    `SELECT p.a, q.b FROM q ${join} p ON ${condition}`,
    `SELECT p.a, q.b FROM p ${join} q ON p.c > 0 WHERE ${condition}`,
    `SELECT q.a, count(*) FROM p ${join} q ON ${condition} GROUP BY q.a`,
  ])),
}));

// The first loop with a filter fills those of the loops inside of it too, whose keys it can compute, and asks them all.
const starSetup = [
  'CREATE TABLE fact(id INTEGER PRIMARY KEY, a, b, c, d)',
  'CREATE TABLE da(id INTEGER PRIMARY KEY, x, y)',
  'CREATE TABLE db(k, x, y)',
  'CREATE INDEX dbk ON db(k, y)',
  'CREATE TABLE dc(k TEXT PRIMARY KEY, x, y) WITHOUT ROWID',
  'CREATE TABLE dd(x, k, y)',
  'CREATE INDEX ddk ON dd(x, k)',
  fillByPlace('fact', 30, (i) => [i, i % 7, i % 6 === 5 ? 'NULL' : i % 5, `'${i % 4}'`, i % 9]),
  ...['da', 'db', 'dc'].map((table) => fillByPlace(table, 6, (i) => [i, i % 3, i % 4])),
  fillByPlace('dd', 12, (i) => [i % 2, i, i % 4]),
  ...writeStatistics([
    ['fact', null, '2000000'], ['da', null, '5000'], ['db', 'dbk', '6000 2 1'], ['dc', 'dc', '7000 1'],
    ['dd', 'ddk', '8000 4000 1'],
  ]),
];

const links = {
  da: ['da.id = fact.a', 'da.id = db.x', 'da.id = dc.x', 'da.id = CAST(fact.c AS INT)'],
  db: ['db.k = fact.b', 'db.k = da.x', 'db.k = dc.y', 'db.k = fact.b AND db.y = fact.a', 'db.k IN (fact.b, 1)'],
  dc: ['dc.k = fact.c', 'dc.k = da.y', 'dc.k = db.y', 'dc.k = fact.c COLLATE binary'],
  dd: ['dd.k = fact.d', 'dd.x = fact.a AND dd.k = fact.d', 'dd.k = da.y', 'dd.x = 1 AND dd.k = fact.d'],
};

const cullings = { da: 'da.y > 0', db: 'db.x = 1', dc: 'dc.y < 3', dd: 'dd.y <> 2' };

const chains = [['da', 'db'], ['db', 'da'], ['dc', 'da', 'db'], ['da', 'dc', 'dd'], ['dd', 'db', 'dc', 'da']];

// The links of one place each, so that some of the tables wait for one behind them, which SQLite then puts first.
const stars = chains.flatMap((chain) => joinWords.map((join) => ({
  name: `Bloom filters of several tables: ${chain.join(', ')} by ${join}`,
  setup: starSetup,
  statements: Array.from({ length: 20 }, (_, i) =>
  {
    const known = (link, place) =>
      Object.keys(links).every((table) => !link.includes(`${table}.`) || chain.slice(0, place + 1).includes(table));
    const conditions = chain.map((table, place) =>
    {
      const usable = join === 'JOIN' ? links[table] : links[table].filter((link) => known(link, place));
      const valid = usable.filter((link) => known(link, chain.length));

      return valid[(i * (place + 1) + place) % valid.length];
    });
    const ons = chain.map((table, place) => `${conditions[place]} AND ${cullings[table]}`);
    const joined = join === 'JOIN'
      ? `, ${chain.join(', ')} WHERE ${ons.join(' AND ')}`
      : chain.map((table, place) => ` ${join} ${table} ON ${ons[place]}`).join('');
    const read = chain.map((table) => `${table}.y`).join(', ');

    return `SELECT fact.id, ${read} FROM fact${joined}${i % 3 === 0 ? ' AND 1' : ''}`;
  }),
})));

// A LEFT JOIN asks for its filter alone, but one behind it can stand in its filter already.
const mixed = {
  name: 'Bloom filters around a LEFT JOIN',
  setup: starSetup,
  statements: ['da.id = fact.a', 'da.id = fact.a AND da.y > 0'].flatMap((first) => [
    ['LEFT JOIN', 'JOIN'], ['JOIN', 'LEFT JOIN'], ['LEFT JOIN', 'CROSS JOIN'], ['CROSS JOIN', 'LEFT JOIN'],
  ].flatMap(([outer, inner]) => [
    'db.k = fact.b AND db.x = 1', 'db.k = fact.b AND db.x > 0', 'db.k = da.x AND db.x > 0', 'db.k = da.x',
    'db.k = coalesce(da.x, 1) AND db.x > 0', 'db.k = fact.b AND da.y = 1 AND db.x > 0', 'db.k IS da.x AND db.x > 0',
  ].flatMap((second) => [
    `SELECT fact.id, da.y, db.y FROM fact ${outer} da ON ${first} ${inner} db ON ${second}`,
    `SELECT fact.id, da.y, db.y FROM fact ${outer} da ON ${first} ${inner} db ON ${second} WHERE da.x IS NOT 1`,
    `SELECT fact.id, da.y, db.y, dc.x FROM fact ${outer} da ON ${first} ${inner} db ON ${second}
      ${outer} dc ON dc.k = fact.c AND dc.y < 2`,
    `SELECT fact.id, da.y, db.y, dc.x FROM fact ${outer} da ON ${first} ${inner} db ON ${second}
      ${inner} dc ON dc.k = db.y AND dc.y < 2`,
  ]))),
};

// A filter of an index without the row, of an expression, and of columns that are computed.
const special = {
  name: 'a Bloom filter over a special index',
  setup: [
    'CREATE TABLE l(a, b)',
    'CREATE TABLE e(x, y, z, g AS (x * 2), h AS (y || \'!\') STORED)',
    'CREATE INDEX ex ON e((x + 1))',
    'CREATE INDEX ep ON e(y) WHERE z > 2',
    'CREATE INDEX en ON e(y) WHERE y IS NOT NULL',
    'CREATE INDEX eg ON e(g)',
    'CREATE INDEX eh ON e(h DESC, z)',
    'CREATE UNIQUE INDEX eu ON e(z, x)',
    'CREATE TABLE w(k TEXT COLLATE nocase, a, b, c, PRIMARY KEY (a, k)) WITHOUT ROWID',
    'CREATE INDEX wb ON w(b)',
    fillByPlace('l', 14, (i) => [i % 9, i % 4 === 0 ? 'NULL' : `'${i}!'`]),
    fillByPlace('e(x, y, z)', 10, (i) => [i, i % 6, i % 5]),
    fillByPlace('w', 10, (i) => [`'k${i}'`, i % 5, i % 3, i]),
    ...writeStatistics([
      ['l', null, '500000'], ['e', 'ex', '900 2'], ['e', 'ep', '400 3'], ['e', 'en', '900 5'], ['e', 'eg', '900 2'],
      ['e', 'eh', '900 3 1'], ['e', 'eu', '900 200 1'], ['w', 'w', '700 90 1'], ['w', 'wb', '700 6'],
    ]),
  ],
  statements: joinWords.flatMap((join) => [
    ['e', 'e.x + 1 = l.a AND e.z > 1'], ['e', 'e.x + 1 = l.a AND e.x + 1 > 2'], ['e', 'e.y = l.a AND e.z > 2'],
    ['e', 'e.y = l.a AND e.z > 2 AND e.x > 1'], ['e', 'e.y = l.a AND e.x > 1'], ['e', 'e.g = l.a AND e.z > 1'],
    ['e', 'e.g = l.a AND e.g > 1'], ['e', 'e.h = l.b AND e.x > 1'], ['e', 'e.h = l.b AND e.z = 1 AND e.x > 1'],
    ['e', 'e.h = l.b AND e.z > 1'], ['e', 'e.z = l.a AND e.x = l.a AND e.y > 1'], ['e', 'e.z = l.a AND e.y = 2'],
    ['w', 'w.a = l.a AND w.c > 2'], ['w', 'w.a = l.a AND w.k = l.b AND w.c > 2'], ['w', 'w.b = l.a AND w.c > 2'],
    ['w', "w.a = l.a AND w.k > 'k2'"], ['w', "w.b = l.a AND w.k = 'K3'"], ['w', 'w.b = l.a AND w.a IN (1, 2)'],
  ].flatMap(([table, condition]) => [
    `SELECT * FROM l ${join} ${table} ON ${condition}`,
    `SELECT l.rowid FROM l ${join} ${table} ON ${condition}`,
    `SELECT l.a, count(*) FROM l ${join} ${table} ON ${condition} GROUP BY l.a`,
    `SELECT l.a, x.c FROM l ${join} ${table} ON ${condition} ${join} w AS x ON x.b = l.a AND x.c > 1`,
  ])),
};

// The columns that a search skips have no key ahead of it.
const skipping = {
  name: 'a Bloom filter over an index whose first column is skipped',
  setup: [
    'CREATE TABLE l(a, b)',
    'CREATE TABLE r(s, k, m, z)',
    'CREATE INDEX rsk ON r(s, k, m)',
    'CREATE TABLE q(id INTEGER PRIMARY KEY, z)',
    fillByPlace('l', 20, (i) => [i % 11, i % 6]),
    fillByPlace('r', 30, (i) => [i % 3, i % 8, i % 4, i % 5]),
    'INSERT INTO q VALUES (1, 1), (2, 0), (3, 1), (4, 1)',
    ...writeStatistics([['l', null, '9000000'], ['r', 'rsk', '50000 10000 4 1'], ['q', null, '300']]),
  ],
  statements: joinWords.flatMap((join) => [
    'r.k = l.a AND r.z > 1', 'r.k = l.a AND r.m = l.b AND r.z > 1', 'r.k = l.a AND r.m > l.b AND r.z > 1',
    'r.k = l.a AND r.s = 1 AND r.z > 1', 'r.k = l.a AND r.s > 0 AND r.z > 1',
  ].flatMap((condition) => [
    `SELECT l.rowid, r.rowid FROM l ${join} r ON ${condition}`,
    `SELECT l.rowid, r.rowid, q.z FROM l ${join} q ON q.id = l.b AND q.z > 0 ${join} r ON ${condition}`,
    `SELECT l.rowid, r.rowid, q.z FROM l ${join} r ON ${condition} ${join} q ON q.id = l.b AND q.z > 0`,
    `SELECT l.rowid, r.rowid, q.z FROM l ${join} r ON ${condition} ${join} q ON q.id = r.m AND q.z > 0`,
  ])),
};

const failingSetup = [
  'CREATE TABLE a(x, y)',
  'CREATE TABLE b(x, y)',
  'CREATE INDEX bx ON b(x)',
  'CREATE TABLE empty(id INTEGER PRIMARY KEY, x, y)',
  'CREATE INDEX emptyx ON empty(x)',
  'INSERT INTO a VALUES (1, 1), (2, 2), (3, 3), (9, 4)',
  "INSERT INTO b VALUES (1, '[1]'), (2, '['), (2, '[3]')",
  ...writeStatistics([['a', null, '1000000'], ['b', 'bx', '1000 2'], ['empty', 'emptyx', '1000 2']]),
];

// The conditions over the table alone run for each of its rows before the loop finds any, and what is missed in an
// empty table spares what is computed behind it.
const failing = {
  name: 'conditions that fail as a Bloom filter is filled',
  setup: failingSetup,
  statements: joinWords.flatMap((join) => [
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND json_extract(b.y, '$[0]') > 0`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND b.y < 'a' AND json_extract(b.y, '$[0]') > 0`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x WHERE json_extract(b.y, '$[0]') > 0`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x WHERE json_extract(b.y, '$[0]') > 0 AND b.y > 1`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = a.x AND b.y = ${FAILING}`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = ${FAILING} AND b.y > 1`,
    `SELECT a.y, b.y FROM a ${join} b ON b.x = json_extract('[', a.x) AND b.y > 1`,
    `SELECT a.y FROM a ${join} empty ON empty.x = a.x AND empty.y = ${FAILING}`,
    `SELECT a.y FROM a ${join} empty ON empty.x = json_extract('[', a.x) AND empty.y > 1`,
    `SELECT a.y FROM a ${join} empty ON empty.id = json_extract('[', a.x) AND empty.y > 1`,
    `SELECT a.y FROM a ${join} empty ON empty.id = a.x AND empty.y > 1 WHERE json_extract('[', a.x)`,
    `SELECT a.y FROM a ${join} b ON b.x = a.x AND b.y > 1 ${join} empty
      ON empty.x = json_extract(b.y, '$[0]') AND empty.y > 1`,
    `SELECT a.y FROM a ${join} b ON b.x = a.x AND b.y > 1 ${join} empty
      ON empty.x = json_extract('[', a.y) AND empty.y > 1`,
    `SELECT a.y FROM a ${join} empty ON empty.x = a.y AND empty.y > 1 ${join} b
      ON b.x = json_extract('[', a.y) AND b.y > 1`,
    // The key further inside is computed as soon as the filter of b has let the row through, though b has none for it.
    `SELECT a.y FROM a ${join} b ON b.x = a.x AND b.y > 1 AND b.y = a.y ${join} empty
      ON empty.x = json_extract('[', a.y) AND empty.y > 1`,
    `SELECT a.y FROM a ${join} b ON b.x = a.x AND b.y > 1 AND b.y = a.y ${join} empty
      ON empty.id = json_extract('[', a.y) AND empty.y > 1`,
  ]),
};

// Beside a filter SQLite checks what the key holds before what is computed, in a table WITHOUT ROWID too, whose key is
// the row. So the error comes from the condition that it checks first, and only for a row that gets there.
const ordered = {
  name: 'the order of the conditions beside a Bloom filter over a PRIMARY KEY',
  setup: [
    'CREATE TABLE a(x, y)',
    'CREATE TABLE w(k, m, c AS (coalesce(m, 1) + 1), d, PRIMARY KEY(k, m DESC)) WITHOUT ROWID',
    'INSERT INTO a VALUES (1, 1), (2, 2), (3, 3), (9, 4)',
    "INSERT INTO w(k, m, d) VALUES (1, 0, '['), (1, -1, '[1]'), (2, -1, '['), (3, 5, '[2]')",
    ...writeStatistics([['a', null, '1000000'], ['w', 'w', '1000 2 1']]),
  ],
  statements: joinWords.flatMap((join) => [
    // The key leaves every row out, or some, or none, behind a computed column whose condition fails.
    `w.c = a.y + ${FAILING} AND w.m + a.y > 9`, `w.c = a.y + ${FAILING} AND w.m + a.y > 7`,
    `json_extract('[', w.c + a.y) AND +w.k > a.y`, `json_extract('[', w.c + a.y) AND w.m + a.y > -9`,
    `json_extract(w.d, '$[' || (w.c - w.c) || ']') < a.y AND w.m + a.y <> 1`,
    // The other way round it fails for the key already, and a search leaves rows out before any condition.
    `w.c > a.y + 9 AND json_extract('[', w.m + a.y)`, `w.c = a.y + ${FAILING} AND w.m > a.y + 9`,
    `CASE a.y WHEN ${FAILING} THEN 1 WHEN w.c THEN 2 END AND w.k IS a.y + 1`,
  ].flatMap((condition) => [
    `SELECT a.y, w.m FROM a ${join} w ON w.k = a.x AND w.d > 'A' WHERE ${condition}`,
    `SELECT a.y, w.m FROM a ${join} w ON w.k = a.x AND w.d > 'A' AND ${condition}`,
    `SELECT a.y, w.m FROM a ${join} w ON w.k = a.x AND ${condition}`,
  ])),
};

// A trigger runs many times in one statement, and what its tables hold changes in between.
const programs = {
  name: 'a Bloom filter in a trigger',
  setup: [
    'CREATE TABLE a(x, y)',
    'CREATE TABLE b(x, y)',
    'CREATE INDEX bx ON b(x)',
    'CREATE TABLE k(id INTEGER PRIMARY KEY, y)',
    'CREATE TABLE seen(what, x, y)',
    'CREATE TABLE changed(x)',
    'INSERT INTO a VALUES (1, 1), (2, 2), (2, 3), (3, 4)',
    'INSERT INTO b VALUES (1, 10), (2, 20), (4, 30)',
    'INSERT INTO k VALUES (1, 1), (4, 1)',
    ...writeStatistics([['a', null, '100000'], ['b', 'bx', '100 1'], ['k', null, '100']]),
    `CREATE TRIGGER added AFTER INSERT ON changed BEGIN
      INSERT INTO b VALUES (new.x, new.x * 100);
      INSERT INTO k VALUES (new.x + 1, new.x);
      INSERT INTO seen SELECT 'added', a.y, b.y FROM a JOIN b ON b.x = a.x AND b.y > 5;
      INSERT INTO seen SELECT 'left', a.y, b.y FROM a LEFT JOIN b ON b.x = a.x AND b.y > new.x * 10;
      INSERT INTO seen SELECT 'both', a.y, b.y FROM a, b, k WHERE b.x = a.x AND b.y > 5 AND k.id = a.x AND k.y > 0;
      DELETE FROM b WHERE y = new.x * 100;
      DELETE FROM k WHERE id = new.x + 1;
    END`,
  ],
  statements: [
    'INSERT INTO changed VALUES (1)',
    'SELECT * FROM seen',
    'INSERT INTO changed VALUES (2), (3), (2)',
    'SELECT * FROM seen',
    'INSERT INTO b SELECT b.x, a.y FROM a JOIN b ON b.x = a.x AND b.y > 1',
    'SELECT * FROM b',
    'CREATE TABLE made AS SELECT a.x, b.y FROM a JOIN b ON b.x = a.x AND b.y > 1',
    'SELECT * FROM made',
    'PRAGMA reverse_unordered_selects = ON',
    'SELECT a.x, b.y FROM a JOIN b ON b.x = a.x AND b.y > 1',
    'SELECT a.x, b.y, k.y FROM a, b, k WHERE b.x = a.x AND b.y > 1 AND k.id = a.x AND k.y > 0',
  ],
};

const topics = [
  keys, rowids, ...counted, ...stars, mixed, special, skipping, failing, ordered, programs,
];

export const plannerBloomFilterCases = createPlannerCases(topics);
