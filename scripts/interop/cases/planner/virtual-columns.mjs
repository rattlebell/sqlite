import { createPlannerCases } from '../../planner/sessions.mjs';

// Queries and changes that read a virtual column over an index which holds the column, or what it is computed from.
// SQLite never reads the column out of the entry by its place. It computes the expression of the column, and finds that
// or a part of it among what the index holds, but not for every type, in every loop, or for a change.
// sqlite3IndexedExprLookup in expr.c. JSON shows which of them it was, because an entry keeps no subtype.

// The last one has no match in a join.
const rows = "VALUES (1, 1, 'x'), (2, 2, 'y'), (3, 3, 'z'), (4, 1, NULL), (5, 5, 'x')";

const buildTable = ({ name, columns, key = null, filter = '', option = '' }) => [
  `CREATE TABLE ${name}(k INT PRIMARY KEY, b, c, ${columns}) ${option}`,
  `INSERT INTO ${name} ${rows}`,
  ...(key === null ? [] : [`CREATE INDEX ${name}_i ON ${name}(${key}) ${filter}`]),
];

// Without a key, SQLite fills an index of its own for a join. An index with a filter holds each row, so that only what
// the entry has to give differs.
const tables = [
  { name: 'held', columns: 'g AS (json_quote(c))', key: 'b, g' },
  { name: 'computed', columns: 'g AS (json_quote(c))', key: 'b, json_quote(c)' },
  { name: 'typed', columns: 'g TEXT AS (json_quote(c))', key: 'b, g' },
  { name: 'covered', columns: 'g TEXT AS (json_quote(c))', key: 'b, c, g' },
  { name: 'computed_beside', columns: 'g TEXT AS (json_quote(c))', key: 'b, json_quote(c), c' },
  { name: 'filtered', columns: 'g AS (json_quote(c))', key: 'b, g', filter: 'WHERE k > 0' },
  { name: 'collated', columns: 'g AS (json_quote(c) COLLATE nocase)', key: 'b, g' },
  { name: 'marked', columns: 'g AS (likely(json_quote(c)))', key: 'b, g' },
  { name: 'constant', columns: "g AS (json_array(json_quote('a')))", key: 'b, g' },
  { name: 'nested', columns: 'e AS (json_quote(c)), g AS (json_array(e, json_quote(c)))', key: 'b, json_quote(c)' },
  { name: 'nested_held', columns: 'e AS (json_quote(c)), g AS (json_array(e, json_quote(c)))', key: 'b, e' },
  { name: 'keyed', columns: 'g AS (json_quote(c))', key: 'b, g', option: 'WITHOUT ROWID' },
  { name: 'stored', columns: 'g AS (json_quote(c)) STORED', key: 'b, g' },
  { name: 'bare', columns: 'g AS (json_quote(c))' },
];

const setup = ['CREATE TABLE o(n)', 'INSERT INTO o VALUES (1), (7), (1), (NULL), (2)', ...tables.flatMap(buildTable)];

const values = ['g', 'json_quote(c)'];

// Each value with the text it has as a string of JSON and as JSON itself.
const conditions = values.flatMap((value) => [
  `json_array(${value}) <> 'q'`,
  ...['["x"]', '["\\"x\\""]', '[null]', '["null"]'].map((text) => `json_array(${value}) = '${text}'`),
]);

const sources = tables.map(({ name, key = null }) => ({
  name: name,
  source: key === null ? name : `${name} INDEXED BY ${name}_i`,
}));

const queries = sources.flatMap(({ name, source }) => [
  ...values.flatMap((value) => [
    `SELECT json_array(${value}) FROM ${source} WHERE b = 1`,
    `SELECT json_array(${value}), c FROM ${source} WHERE b = 1`,
    `SELECT ${value}, ${value} || 'z' FROM ${source} WHERE b = 1`,
    `SELECT json_array(${value}) FROM ${source} WHERE b = 1 ORDER BY ${value}`,
    `SELECT json_array(${value}) FROM ${source} WHERE b = 1 ORDER BY ${value} DESC, c`,
    `SELECT json_group_array(${value}) FROM ${source} WHERE b = 1`,
    `SELECT json_group_array(${value} ORDER BY ${value}) FROM ${source} WHERE b = 1`,
    `SELECT json_group_array(DISTINCT ${value} ORDER BY ${value}) FROM ${source} WHERE b = 1`,
    `SELECT json_group_array(${value}) FROM ${source} WHERE b >= 1 GROUP BY b`,
    ...values.map((group) => `SELECT json_array(${value}), count(*) FROM ${source} WHERE b = 1 GROUP BY ${group}`),
    `SELECT DISTINCT json_array(${value}) FROM ${source} WHERE b = 1`,
    `SELECT json_array(${value}) FROM ${source} WHERE b IN (2, 3) ORDER BY b DESC`,
    `SELECT json_array(${value}) FROM ${name} WHERE b = 1 OR b = 2`,
  ]),
  ...conditions.flatMap((condition) => [
    `SELECT g FROM ${source} WHERE b = 1 AND ${condition}`,
    `SELECT count(*) FROM ${source} WHERE b = 1 AND ${condition}`,
    `SELECT g FROM ${name} WHERE (b = 1 AND ${condition}) OR (b = 2 AND ${condition})`,
  ]),
]);

const joins = sources.flatMap(({ source }) => ['JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN'].flatMap((join) => [
  ...values.flatMap((value) => [
    `SELECT json_array(${value}), n FROM o ${join} ${source} ON b = n`,
    `SELECT json_array(${value}), c, n FROM o ${join} ${source} ON b = n`,
    `SELECT json_group_array(${value} ORDER BY ${value}) FROM o ${join} ${source} ON b = n`,
  ]),
  ...conditions.flatMap((condition) => [
    `SELECT g, n FROM o ${join} ${source} ON b = n AND ${condition}`,
    `SELECT g, n FROM o ${join} ${source} ON b = n WHERE ${condition}`,
  ]),
]));

// What a statement changes stays for the next one.
const changes = tables.flatMap(({ name }) => conditions.flatMap((condition) => [
  `UPDATE ${name} SET c = c || 'n' WHERE b = 1 AND ${condition}; SELECT * FROM ${name}`,
  `UPDATE ${name} SET b = b + 1 WHERE b = 2 AND ${condition} RETURNING json_array(g), json_array(json_quote(c))`,
  `UPDATE ${name} SET c = json_array(g) WHERE b = 3 AND ${condition}; SELECT * FROM ${name}`,
  `DELETE FROM ${name} WHERE b = 1 AND ${condition} RETURNING json_array(g), json_array(json_quote(c))`,
  `REPLACE INTO ${name} ${rows}; SELECT * FROM ${name}`,
  `DELETE FROM ${name} WHERE b = 1 AND ${condition}; SELECT * FROM ${name}`,
  `REPLACE INTO ${name} ${rows}; SELECT * FROM ${name}`,
]));

// From the third loop on SQLite looks first if the table has a row, but not where the index covers it, as one with a
// virtual column does to it. An error in the loops around the empty table shows which of the two it is.
const emptyTables = {
  name: 'virtual columns of an index over an empty table',
  setup: [
    'CREATE TABLE a(x)',
    'INSERT INTO a VALUES (-9223372036854775808)',
    'CREATE TABLE b(y)',
    'INSERT INTO b VALUES (1)',
    'CREATE TABLE t(b, c, g AS (json_quote(c)))',
    'CREATE INDEX t_g ON t(b, g)',
    'CREATE INDEX t_gc ON t(b, g, c)',
    'CREATE INDEX t_e ON t(b, json_quote(c))',
  ],
  statements: ['t_g', 't_gc', 't_e'].flatMap((index) => [
    'g', 'json_array(g)', 'json_quote(c)', 'json_array(json_quote(c))', 'c', 'count(g)', 't.rowid', 'y',
  ].flatMap((read) => [
    `SELECT ${read} FROM a CROSS JOIN b CROSS JOIN t INDEXED BY ${index} WHERE t.b = y AND abs(x) > 0`,
    `SELECT ${read} FROM a CROSS JOIN b CROSS JOIN t INDEXED BY ${index} WHERE t.b = y AND abs(x) > 0 AND g > 1`,
    `SELECT ${read} FROM a CROSS JOIN b LEFT JOIN t INDEXED BY ${index} ON t.b = y WHERE abs(x) > 0`,
  ])),
};

// SQLite makes the index of a UNIQUE in front of AS before it learns that the column is a virtual one, so it never looks
// for the expression of the column there.
const uniqueColumns = [
  'g UNIQUE AS (json_quote(c))', 'g AS (json_quote(c)) UNIQUE', 'g TEXT UNIQUE AS (json_quote(c)) UNIQUE',
  'g UNIQUE COLLATE nocase AS (json_quote(c))', 'g AS (json_quote(c)), UNIQUE (g)',
  'g UNIQUE AS (json_quote(c)), UNIQUE (b, g)', 'g UNIQUE AS (json_quote(c)) STORED', 'g INT UNIQUE AS (b + 1)',
];

const unique = {
  name: 'virtual columns with UNIQUE in front of AS and behind it',
  setup: [
    'CREATE TABLE o(n)',
    `INSERT INTO o VALUES (1), ('"x"'), (2), (NULL)`,
    ...uniqueColumns.flatMap((column, place) => ['', 'WITHOUT ROWID'].flatMap((option, form) => [
      `CREATE TABLE t${place}${form}(b INT PRIMARY KEY, c, ${column}) ${option}`,
      `INSERT INTO t${place}${form} VALUES (1, 'x'), (2, 'y'), (3, NULL), (4, 7)`,
    ])),
  ],
  statements: uniqueColumns.flatMap((_, place) => [0, 1].flatMap((form) => {
    const name = `t${place}${form}`;

    return [
      ...["g = '\"x\"'", "g > '\"'", 'g = 2', "b = 1 AND g = '\"x\"'"].flatMap((condition) => [
        `SELECT json_array(g) FROM ${name} WHERE ${condition}`,
        `SELECT json_array(json_quote(c)), g FROM ${name} WHERE ${condition}`,
        `SELECT g FROM ${name} WHERE ${condition}`,
        `SELECT count(*) FROM ${name} WHERE ${condition}`,
        `SELECT b FROM ${name} WHERE ${condition} AND json_array(g) = '["x"]'`,
        `SELECT b FROM ${name} WHERE ${condition} AND json_array(g) = '["\\"x\\""]'`,
      ]),
      `SELECT json_array(g) FROM ${name} ORDER BY g`,
      `SELECT json_group_array(g ORDER BY g) FROM ${name}`,
      `SELECT json_array(g), n FROM o LEFT JOIN ${name} ON g = n`,
      `SELECT json_array(g), n FROM o FULL JOIN ${name} ON g = n WHERE json_array(g) <> '["x"]'`,
      `SELECT g, max(b) FROM ${name} GROUP BY g`,
    ];
  })),
};

const typedColumns = [
  'INT AS (c)', 'AS (c)', 'TEXT AS (+c)', 'REAL AS (c + 1)', 'INT AS (c + 1)', 'AS (c + 1)',
  'NUMERIC AS (CAST(c AS NUMERIC))', 'REAL AS (CAST(c AS REAL))', 'INT AS (CAST(c AS REAL))',
  "AS (coalesce(c, 'none'))",
];

const typedReads = ['c', '+c', 'c + 1', 'CAST(c AS NUMERIC)', 'CAST(c AS REAL)', "coalesce(c, 'none')", 'g'];

// An index holds what the type of the column made of the value.
const types = {
  name: 'virtual columns of each type and what they are computed from',
  setup: [
    'CREATE TABLE o(n)',
    'INSERT INTO o VALUES (1), (7), (1), (NULL)',
    ...typedColumns.flatMap((column, place) => [
      `CREATE TABLE t${place}(b, c, g ${column})`,
      `INSERT INTO t${place} VALUES (1, 5), (1, '7'), (2, 2.5), (1, 9007199254740993.0), (3, 'x'), (1, NULL)`,
      `CREATE INDEX i${place} ON t${place}(b, g)`,
    ]),
  ],
  statements: typedColumns.flatMap((_, place) => typedReads.flatMap((read) => [
    `SELECT ${read}, typeof(${read}) FROM t${place} INDEXED BY i${place} WHERE b = 1`,
    `SELECT ${read}, typeof(${read}), g, typeof(g) FROM t${place} INDEXED BY i${place} WHERE b = 1`,
    `SELECT max(${read}), min(g) FROM t${place} INDEXED BY i${place} WHERE b = 1`,
    `SELECT c FROM t${place} INDEXED BY i${place} WHERE b = 1 AND ${read} > 5`,
    `SELECT ${read}, g, n FROM o LEFT JOIN t${place} INDEXED BY i${place} ON b = n`,
    `SELECT ${read}, g, n FROM o FULL JOIN t${place} INDEXED BY i${place} ON b = n`,
  ])),
};

const realColumns = [
  { column: 'g REAL AS (CAST(d AS REAL))', value: 'CAST(d AS REAL)' },
  { column: 'g REAL AS (c COLLATE nocase)', value: 'c COLLATE nocase' },
  { column: 'g REAL AS (d)', value: 'd' },
  { column: 'g REAL AS (CAST(d AS REAL)), h AS (g / 2)', value: 'h' },
];

// An entry holds an integer for a real of a stored column where it can, but not for one of a virtual column. Here each
// side writes its own entries.
const writtenReals = {
  name: 'virtual columns of reals in entries that a change writes',
  setup: [
    'CREATE TABLE o(n)',
    'INSERT INTO o VALUES (1), (7)',
    ...realColumns.flatMap(({ column }, place) => [
      `CREATE TABLE t${place}(b, c REAL, d, ${column})`,
      `CREATE INDEX i${place} ON t${place}(b, g)`,
    ]),
  ],
  statements: realColumns.flatMap(({ value }, place) => [
    `INSERT INTO t${place} VALUES (1, 3, '3'), (1, 4.0, 4), (2, '2.5', 2.5), (3, NULL, 'x'), (1, 1e300, 5.0)`,
    `UPDATE t${place} SET c = 7, d = '7' WHERE b = 2`,
    `UPDATE t${place} SET b = 1`,
    `DROP INDEX i${place}`,
    `CREATE INDEX i${place} ON t${place}(b, g)`,
    'REINDEX',
  ].flatMap((change) => [
    change,
    `SELECT ${value}, typeof(${value}), g, typeof(g) FROM t${place} WHERE b = 1`,
    `SELECT (${value}) / 2, g / 2 FROM t${place} WHERE b = 1 AND (${value}) / 2 = 1.5`,
    `SELECT typeof(${value}), count(*) FROM o RIGHT JOIN t${place} ON b = n GROUP BY typeof(${value})`,
  ])),
};

// The text is a real for the type of the column, and the entry holds that real. Where a query reads the entry, SQLite
// makes the real one of the column once more, which is an integer. sqlite3VdbeIntegerAffinity in vdbemem.c.
const convertedTwice = {
  name: 'virtual columns out of an entry',
  setup: [
    'CREATE TABLE i(a, c INTEGER AS (a))',
    'CREATE TABLE t(a, c TEXT AS (a))',
    'CREATE TABLE r(a, c REAL AS (a))',
    'CREATE TABLE s(a ANY, c INTEGER AS (a)) STRICT',
    ...['i', 't', 'r', 's'].flatMap((name) => [
      `CREATE INDEX ${name}c ON ${name}(c)`,
      `INSERT INTO ${name} VALUES (1), ('2.0'), (NULL)`,
    ]),
    ...['i', 't', 'r'].map((name) => `INSERT INTO ${name} VALUES ('-9223372036854775808.0')`),
  ],
  statements: ['i', 't', 'r', 's'].flatMap((name) => [
    `SELECT * FROM ${name}`,
    `SELECT c, typeof(c) FROM ${name} ORDER BY c`,
    `SELECT * FROM ${name} ORDER BY c`,
    `SELECT c FROM ${name} WHERE c < 2`,
    `SELECT i.a, ${name}.c FROM i LEFT JOIN ${name} ON ${name}.c = i.c + 1`,
  ]),
};

const columnPairs = [
  { name: 'JSON', columns: 'v AS (a + b), w AS (json_quote(c))' },
  { name: 'JSON with a type', columns: 'v INT AS (a + b), w TEXT AS (json_quote(c))' },
  { name: 'reals', columns: 'v REAL AS (a), w REAL AS (CAST(c AS REAL))' },
  { name: 'a collation', columns: 'v TEXT AS (a), w AS (c COLLATE nocase)' },
];

const indexesOfPairs = [
  { name: 'no index', indexes: [] },
  { name: 'an index of the column', indexes: ['CREATE INDEX tv ON t(v)', 'CREATE INDEX tw ON t(w, a)'] },
  {
    name: 'an index of its expression',
    indexes: [
      'CREATE INDEX tab ON t(a + b, a)',
      'CREATE INDEX tj ON t(json_quote(c))',
      'CREATE INDEX tr ON t(CAST(c AS REAL))',
    ],
  },
  { name: 'an index of what it reads', indexes: ['CREATE INDEX tabc ON t(a, b, c)', 'CREATE INDEX tc ON t(c, a, b)'] },
];

const queriesOnPairs = ['v', 'w'].flatMap((column) => [
  // A query reads the column of the row around.
  ...[`t.${column}`, 't.a'].flatMap((order) => [
    `SELECT ${order}, (SELECT t.${column}), (SELECT max(p) FROM u WHERE p <= t.${column}) FROM t ORDER BY ${order}`,
    `SELECT ${order}, (SELECT count(*) FROM t AS s WHERE s.${column} = t.${column}) FROM t ORDER BY ${order}`,
    `SELECT ${order} FROM t WHERE ${order} > 1 AND EXISTS (SELECT 1 FROM u WHERE q = t.${column}) ORDER BY ${order}`,
  ]),
  `SELECT s.k, t.k, (SELECT t.${column}), (SELECT q FROM u WHERE q = t.${column}) FROM t AS s LEFT JOIN t ON t.a = s.b`,
  `SELECT s.k, t.k FROM t AS s LEFT JOIN t ON t.${column} IN (SELECT q FROM u WHERE p = s.${column}) WHERE s.a > 0`,
  // The table of the query has it.
  `SELECT p, (SELECT ${column} FROM t WHERE a = p), (SELECT ${column} FROM t WHERE ${column} > p ORDER BY 1) FROM u`,
  `SELECT t.k, (SELECT group_concat(s.${column}) FROM t AS s WHERE s.a = t.${column} OR s.${column} = t.a) FROM t`,
  // It stands to the left of IN.
  ...['IN', 'NOT IN'].flatMap((word) => [
    `SELECT k FROM t WHERE ${column} ${word} (SELECT p FROM u WHERE p IS NOT NULL)`,
    `SELECT k, ${column} ${word} (SELECT q FROM u) FROM t`,
    `SELECT k FROM t WHERE a > 0 AND ${column} ${word} (SELECT q FROM u WHERE p > t.a)`,
    `SELECT k FROM t WHERE (${column}, a) ${word} (SELECT q, p FROM u)`,
    // The query gives it.
    `SELECT p FROM u WHERE p ${word} (SELECT ${column} FROM t)`,
    `SELECT p FROM u WHERE q ${word} (SELECT ${column} FROM t WHERE ${column} IS NOT NULL)`,
    `SELECT p FROM u WHERE (q, p) ${word} (SELECT ${column}, a FROM t)`,
  ]),
  // The value of a query keeps the subtype that SQLite does not expect a column to have.
  ...[
    `SELECT t.${column}`, `SELECT +t.${column}`, 'SELECT json_quote(t.c)', `SELECT coalesce(t.${column}, 1)`,
    `SELECT iif(t.a > 1, t.${column}, json_quote(t.c))`, `SELECT (SELECT t.${column})`,
    'SELECT (SELECT json_quote(t.c))',
    `VALUES (t.${column})`, `VALUES (t.${column}), (t.a)`, `SELECT max(s.${column}) FROM t AS s WHERE s.a >= t.a`,
    'SELECT max(json_quote(s.c)) FROM t AS s WHERE s.a >= t.a', `SELECT s.${column} FROM t AS s GROUP BY s.${column}`,
    'SELECT json_quote(s.c) FROM t AS s GROUP BY json_quote(s.c)',
    'SELECT json_quote(s.c) FROM t AS s WHERE s.k = t.k GROUP BY json_quote(s.c)',
    'SELECT coalesce(json_quote(s.c), 1) FROM t AS s WHERE s.k = t.k GROUP BY json_quote(s.c)',
    'SELECT DISTINCT json_quote(s.c) FROM t AS s ORDER BY json_quote(s.c)', `SELECT DISTINCT s.${column} FROM t AS s`,
    `SELECT s.${column} FROM t AS s ORDER BY s.${column} DESC`, `SELECT s.${column} FROM t AS s LIMIT 1 OFFSET 1`,
  ].map((query) => `SELECT k, json_array((${query})) FROM t`),
  `SELECT json_array((SELECT max(t.${column}))), json_array((SELECT max(json_quote(t.c)))) FROM t`,
  `SELECT json_array((SELECT t.${column})), json_array((SELECT max(t.${column}))) FROM t GROUP BY t.${column}`,
  `SELECT json_group_array((SELECT t.${column})), json_group_array((SELECT t.${column}) ORDER BY t.k) FROM t`,
]);

const besideQueries = columnPairs.flatMap(({ name, columns }) => indexesOfPairs.map((held) => ({
  name: `virtual columns of ${name} beside a query over ${held.name}`,
  setup: [
    `CREATE TABLE t(k INTEGER PRIMARY KEY, a, b, c, ${columns})`,
    'INSERT INTO t '
      + "VALUES (1, 1, 2, 'p'), (2, 3, 4, 'q'), (3, 5, 6, NULL), (4, 2, 2, '7'), (5, NULL, 1, 'Q'), (6, 1, 2, 7)",
    'CREATE TABLE u(p, q)',
    "INSERT INTO u VALUES (1, 'p'), (3, 'q'), (7, '\"q\"'), (8, '1'), (11, 7), (NULL, 'P')",
    'CREATE INDEX uq ON u(q)',
    ...held.indexes,
  ],
  statements: queriesOnPairs,
})));

export const plannerVirtualColumnCases = createPlannerCases([
  { name: 'virtual columns of an index in a query', setup: setup, statements: queries },
  { name: 'virtual columns of an index in a join', setup: setup, statements: joins },
  { name: 'virtual columns of an index in a change', setup: setup, statements: changes },
  emptyTables,
  unique,
  types,
  writtenReals,
  convertedTwice,
  ...besideQueries,
]);
