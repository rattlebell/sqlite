import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// The rows and the plans of compounds: which run one query behind the other, and which merge two halves in one order.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE)',
  'CREATE TABLE u(x, y TEXT, z REAL)',
  'CREATE TABLE r(k COLLATE RTRIM, l)',
  'CREATE INDEX t_b ON t(b)',
  'CREATE INDEX u_xy ON u(x, y)',
  "INSERT INTO t VALUES (1, 3, 'b'), (2, NULL, 'B'), (5, 1, 'a'), (9, 3, NULL), (10, 'x', 'C')",
  "INSERT INTO u VALUES (3, 'b', 1.5), (NULL, 'c', 2), (1, 'B', NULL), (3, 'b', 1.5), ('x', 'A', 0)",
  "INSERT INTO r VALUES ('x ', 1), ('x', 2), (3, 3)",
  'CREATE VIEW v AS SELECT a, b FROM t UNION SELECT x, y FROM u',
  'CREATE VIEW w AS SELECT b FROM t UNION ALL SELECT x FROM u',
  'CREATE VIEW ordered(x) AS SELECT k FROM r UNION ALL SELECT b FROM t ORDER BY 1',
  // The query around the one whose ORDER BY has a COLLATE has a number of its own in a view.
  'CREATE VIEW numbered AS SELECT (SELECT b FROM t INTERSECT SELECT x FROM u ORDER BY 1 COLLATE NOCASE) AS n FROM t',
  // A copy of it has the same one.
  `CREATE VIEW copied AS SELECT
    (SELECT b FROM t INTERSECT SELECT x FROM u ORDER BY 1 COLLATE NOCASE) BETWEEN 1 AND 3 AS n,
    (SELECT b FROM t UNION SELECT x FROM u ORDER BY 1 COLLATE RTRIM) AS m FROM t GROUP BY m ORDER BY m, 1`,
];

const operators = ['UNION ALL', 'UNION', 'EXCEPT', 'INTERSECT'];

const pairs = operators.flatMap((operator) => [
  `SELECT b FROM t ${operator} SELECT x FROM u`,
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u`,
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u ORDER BY 2 DESC`,
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u ORDER BY c, 1 DESC NULLS LAST`,
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u ORDER BY c COLLATE BINARY, 1`,
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u ORDER BY c, b, c DESC`,
  `SELECT k FROM r ${operator} SELECT b FROM t`,
  `SELECT b FROM t ${operator} SELECT k FROM r`,
  `SELECT DISTINCT b FROM t ${operator} SELECT DISTINCT x FROM u ORDER BY 1`,
  `SELECT b, count(*) FROM t GROUP BY b ${operator} SELECT x, sum(z) FROM u GROUP BY x ORDER BY 2, 1`,
  `SELECT count(*) FROM t ${operator} SELECT max(x) FROM u`,
  `SELECT a FROM t WHERE a > 2 ${operator} SELECT x FROM u, t WHERE x = a ORDER BY 1 DESC`,
]);

const limits = operators.flatMap((operator) => [
  ...['LIMIT 1', 'LIMIT 2', 'LIMIT 1 OFFSET 1', 'LIMIT 0', 'LIMIT -1 OFFSET 7', 'LIMIT 3 OFFSET 4', 'LIMIT 1 + 0']
    .map((limit) => `SELECT b FROM t ${operator} SELECT x FROM u ${limit}`),
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u ORDER BY 2 NULLS LAST LIMIT 4 OFFSET 2`,
  `SELECT b, c FROM t ${operator} SELECT x, y FROM u ORDER BY 2 COLLATE BINARY DESC LIMIT 2`,
  `SELECT b, ${FAILING} FROM t ${operator} SELECT x, 2 FROM u LIMIT 0`,
  `SELECT x, 2 FROM u ${operator} SELECT b, ${FAILING} FROM t LIMIT 3`,
]);

const chains = [
  'SELECT b FROM t UNION ALL SELECT x FROM u UNION SELECT 7 LIMIT 1',
  'SELECT b FROM t UNION SELECT x FROM u UNION ALL SELECT 7 LIMIT 1',
  'SELECT b FROM t UNION SELECT x FROM u UNION ALL SELECT 7 ORDER BY 1 LIMIT 3',
  'SELECT b FROM t INTERSECT SELECT x FROM u EXCEPT SELECT 1 UNION SELECT 8',
  'SELECT 1, 2 UNION ALL SELECT 3',
  'SELECT a FROM t UNION SELECT x FROM u ORDER BY y',
  // The row of the first query compares by BINARY, but the compound takes the collation of the second query.
  "SELECT (1, a COLLATE RTRIM) = (2, 3) FROM t UNION SELECT 'a' COLLATE NOCASE UNION SELECT 'A'",
  "SELECT (b, a COLLATE RTRIM) = (2, 3) FROM t UNION SELECT 'a' COLLATE NOCASE UNION SELECT 'A'",
  ...operators.flatMap((operator) => [3, 4, 5, 6, 7, 8, 9].map((count) =>
    Array.from({ length: count }, (_, i) => `SELECT ${i % 4}${i % 3 === 0 ? ' FROM t' : ''}`).join(` ${operator} `))),
  ...operators.map((operator) => `${
    Array.from({ length: 5 }, (_, i) => `SELECT a + ${i} FROM t`).join(` ${operator} `)} ORDER BY 1 DESC LIMIT 4`),
];

const values = [
  'VALUES (3), (1), (2) UNION SELECT 3',
  'VALUES (3), (1), (2) UNION ALL SELECT 3',
  'SELECT 3 UNION VALUES (3), (1), (2)',
  'SELECT 3 UNION ALL VALUES (3), (1), (2)',
  'VALUES (1), (2) INTERSECT VALUES (2), (3)',
  'VALUES (1) UNION VALUES (2)',
  // A row that is not constant, which a CAST is not, makes the rows a compound.
  'VALUES (3), (abs(1)), (2), (4)',
  'VALUES (abs(3)), (1), (2), (4)',
  'VALUES (CAST(3 AS INT)), (1), (2), (4)',
  "SELECT 3 UNION ALL VALUES (3), ('a' COLLATE NOCASE), (2)",
  'SELECT * FROM (VALUES (1), (abs(2)), (3)) WHERE column1 > 1',
  'SELECT a FROM t WHERE a IN (VALUES (abs(1)), (9))',
  'SELECT a, (SELECT sum(column1) FROM (VALUES (1), (t.a), (3))) FROM t',
];

const inExpressions = [
  'SELECT (SELECT b FROM t UNION SELECT x FROM u)',
  'SELECT (SELECT b FROM t UNION SELECT x FROM u ORDER BY 1 DESC)',
  'SELECT (SELECT b FROM t EXCEPT SELECT x FROM u LIMIT 1 OFFSET 1)',
  'SELECT (SELECT b FROM t EXCEPT SELECT x FROM u LIMIT 5)',
  'SELECT EXISTS (SELECT b FROM t EXCEPT SELECT x FROM u), EXISTS (SELECT 1 WHERE 0 UNION SELECT 2 WHERE 0)',
  'SELECT EXISTS (SELECT DISTINCT b FROM t UNION ALL SELECT DISTINCT x FROM u ORDER BY 1)',
  // The column of the query around a compound is no value without an affinity, so that another order of a counts.
  "SELECT b FROM t WHERE b = (SELECT 3 EXCEPT SELECT 'A' ORDER BY 1 COLLATE NOCASE) GROUP BY b",
  "SELECT b FROM t WHERE b = (SELECT 3 EXCEPT SELECT 'A' ORDER BY 1) GROUP BY b",
  // It has the type and the collation of the whole compound, and a compound alone those of its last query.
  ...['ORDER BY 1', 'ORDER BY 1 COLLATE NOCASE', 'ORDER BY 1 COLLATE RTRIM'].flatMap((order) => [
    `SELECT CASE (SELECT a FROM t UNION SELECT 9 ${order}) WHEN '1' THEN 'yes' END`,
    `SELECT '1' = (SELECT a FROM t UNION SELECT 9 ${order})`,
    `SELECT 'c' IN (SELECT c FROM t EXCEPT SELECT 9 ${order}), 'c' IN (SELECT 'q' UNION SELECT c FROM t ${order})`,
    `SELECT x FROM u WHERE x || '' IN (SELECT a FROM t EXCEPT SELECT 9 ${order})`,
    `SELECT ('1', 1) = (SELECT a, 1 FROM t EXCEPT SELECT 9, 2 ${order})`,
  ]),
  // Only the last query of the compound loses its DISTINCT.
  ...['', ' LIMIT 2', ' LIMIT 1 OFFSET 1'].map((limit) => `SELECT EXISTS (
    SELECT DISTINCT z FROM u INTERSECT SELECT DISTINCT c FROM t EXCEPT SELECT DISTINCT l FROM r${limit})`),
  // The aggregates of the last query of the compound come first.
  'SELECT (SELECT sum(b ORDER BY c) UNION SELECT group_concat(DISTINCT b)) FROM t',
  'SELECT (SELECT 1 UNION ALL SELECT sum(b ORDER BY c) EXCEPT SELECT group_concat(DISTINCT b)) FROM t',
  'SELECT a FROM t WHERE b IN (SELECT x FROM u UNION SELECT 1)',
  'SELECT a FROM t WHERE b IN (SELECT x FROM u EXCEPT SELECT 1)',
  'SELECT a FROM t WHERE b IN (SELECT x FROM u INTERSECT SELECT 3 ORDER BY 1 LIMIT 1)',
  "SELECT a FROM t WHERE (b, c) IN (SELECT x, y FROM u UNION ALL SELECT 1, 'a')",
  "SELECT a FROM t WHERE (b, c) IN (SELECT x, y FROM u UNION ALL SELECT 1, 'a' ORDER BY 2)",
  'SELECT a FROM t WHERE a IN (SELECT 5 UNION SELECT 9 UNION SELECT 1) ORDER BY a DESC',
  'SELECT a, (SELECT x FROM u WHERE x = b UNION ALL SELECT a) FROM t',
  'SELECT a, (SELECT x FROM u WHERE x = b UNION SELECT a ORDER BY 1 DESC) FROM t',
  'SELECT a FROM t WHERE EXISTS (SELECT x FROM u WHERE x = b UNION SELECT 1 WHERE a = 2 LIMIT 1 OFFSET 0)',
  'SELECT 1 UNION ALL SELECT (SELECT 2 UNION SELECT 3) UNION ALL SELECT 4',
  'SELECT b, (SELECT b FROM t INTERSECT SELECT x FROM u ORDER BY 1 COLLATE NOCASE) FROM t',
];

const behindFrom = [
  'SELECT * FROM (SELECT b FROM t UNION SELECT x FROM u) WHERE b > 1',
  'SELECT * FROM (SELECT b FROM t UNION SELECT x FROM u) ORDER BY 1',
  'SELECT * FROM (SELECT b FROM t UNION SELECT x FROM u) ORDER BY 1 DESC',
  'SELECT * FROM (SELECT b FROM t UNION ALL SELECT x FROM u) ORDER BY 1',
  'SELECT * FROM (SELECT b FROM t UNION ALL SELECT x FROM u ORDER BY 1) ORDER BY 1',
  'SELECT * FROM (SELECT b, c FROM t UNION ALL SELECT x, y FROM u ORDER BY 2) ORDER BY 1',
  'SELECT * FROM (SELECT b, c FROM t UNION SELECT x, y FROM u) ORDER BY 1, c + 1',
  'SELECT DISTINCT b FROM (SELECT b FROM t UNION SELECT x FROM u)',
  'SELECT * FROM t JOIN (SELECT b FROM t UNION SELECT x FROM u) AS q ON q.b = t.b',
  'SELECT * FROM (SELECT b FROM t UNION SELECT x FROM u) AS q JOIN t ON q.b = t.b',
  'SELECT * FROM t LEFT JOIN (SELECT b FROM t UNION ALL SELECT x FROM u LIMIT 3) AS q ON q.b = t.b',
  `SELECT * FROM t, (SELECT b AS e, c AS f FROM t UNION SELECT x, y FROM u ORDER BY f COLLATE BINARY LIMIT 4)
    WHERE e = b`,
  'SELECT typeof(b), b FROM (SELECT b FROM t UNION SELECT z FROM u)',
  "SELECT group_concat(b, '|') FROM (SELECT b FROM t UNION ALL SELECT x FROM u)",
  'SELECT a FROM t UNION ALL SELECT * FROM (SELECT x FROM u UNION SELECT 4) LIMIT 7',
  'SELECT * FROM v',
  'SELECT * FROM v JOIN v AS k ON v.a = k.b',
  'SELECT * FROM w, w AS k WHERE w.b = k.b',
  'SELECT max(b) FROM v',
  'SELECT count(*) FROM w',
  'SELECT b, count(*) FROM w GROUP BY b',
  'SELECT DISTINCT b FROM v ORDER BY a LIMIT 3',
  'SELECT n FROM numbered',
  'SELECT * FROM copied',
  'SELECT * FROM copied AS p, copied AS q ORDER BY q.m',
  // Of two reads only the one that is written has the order of the merge.
  'SELECT q.a FROM v AS p, v AS q ORDER BY q.a',
  'SELECT DISTINCT q.a FROM v AS p, v AS q',
  'SELECT p.a FROM v AS p, v AS q ORDER BY p.a',
  'SELECT q.x FROM ordered AS p CROSS JOIN ordered AS q ORDER BY p.x, q.x',
  'WITH c AS (SELECT a FROM t UNION SELECT x FROM u) SELECT (SELECT a FROM c ORDER BY 1), (SELECT a FROM c ORDER BY 1)',
  `WITH c AS (SELECT k FROM r UNION ALL SELECT a FROM t ORDER BY 1)
    SELECT (SELECT k FROM c ORDER BY 1), (SELECT k FROM c ORDER BY 1), (SELECT k FROM c ORDER BY 1 COLLATE BINARY)`,
];

// Each has one read of the common table, but for the copies that a compound makes.
const copied = [
  'SELECT (SELECT a FROM c) AS x, a AS y FROM t UNION SELECT 1, 2',
  'SELECT 1, 2 UNION SELECT (SELECT a FROM c) AS x, a AS y FROM t',
  'SELECT (SELECT a FROM c) AS x, a AS y FROM t UNION ALL SELECT 1, 2',
  'SELECT (SELECT a FROM c) AS x, a AS y FROM t UNION SELECT 1, 2 LIMIT 1',
  'SELECT 1, 2 UNION ALL SELECT (SELECT a FROM c), a FROM t ORDER BY 2',
  'SELECT 1, 2 UNION ALL SELECT (SELECT a FROM c), a FROM t ORDER BY 1',
  'SELECT 1, 2 UNION SELECT (SELECT a FROM c), a FROM t ORDER BY 1 COLLATE NOCASE',
  'SELECT 1 UNION SELECT 2 UNION SELECT (SELECT a FROM c) UNION SELECT 4 UNION SELECT 5',
  'SELECT a FROM t UNION ALL SELECT x FROM u LIMIT (SELECT a FROM c)',
  'SELECT a FROM t UNION ALL SELECT x FROM u LIMIT 3 OFFSET (SELECT a FROM c)',
  'SELECT a FROM t UNION SELECT x FROM u LIMIT (SELECT a FROM c)',
  'SELECT * FROM c UNION ALL SELECT * FROM c',
  'SELECT * FROM c EXCEPT SELECT b FROM t',
  'SELECT a FROM t WHERE b IN (SELECT a FROM c UNION SELECT 3)',
].map((sql) => `WITH c AS (SELECT a FROM t LIMIT 3) ${sql}`);

const withPlaced = [...setup, 'CREATE TABLE placed(n)', 'INSERT INTO placed VALUES (1), (2), (3)'];

// What the LIMIT names is looked for before the common tables of the compound are known, so none of them is meant.
const outsideLimits = operators.flatMap((operator) => ['LIMIT', 'LIMIT 1 OFFSET'].flatMap((clause) =>
{
  const compound = `SELECT b FROM t ${operator} SELECT x FROM u`;
  const limited = `WITH named AS (SELECT 1 AS n UNION ALL SELECT 2)
    ${compound} ORDER BY 1 COLLATE NOCASE ${clause} (SELECT count(*) FROM named)`;
  const placed = `WITH placed AS (SELECT 1 AS n UNION ALL SELECT 2)
    ${compound} ORDER BY 1 COLLATE NOCASE ${clause} (SELECT count(*) FROM placed)`;

  return [
    limited,
    placed,
    `WITH named AS (SELECT 5) SELECT * FROM (${limited})`,
    `WITH placed AS (SELECT 5) SELECT * FROM (${placed})`,
    `SELECT (${placed}), a FROM t`,
    `WITH named AS (SELECT 5) SELECT a FROM t WHERE b IN (${limited})`,
  ];
}));

const limitViews = [
  `CREATE VIEW limited AS WITH placed AS (SELECT 1 AS n UNION ALL SELECT 2)
    SELECT b FROM t UNION SELECT x FROM u ORDER BY 1 COLLATE NOCASE LIMIT (SELECT count(*) FROM placed)`,
  'SELECT * FROM limited',
  'WITH placed AS (SELECT 5) SELECT * FROM limited AS p, limited AS q',
];

// The last pass of the join checks the condition of WHERE once more, whose queries keep their numbers. No loop searches
// by a NOT IN.
const rowsAlone = [
  'VALUES (a), (1), (7)',
  'VALUES (1), (3), (7)',
  'VALUES (1), (3) UNION VALUES (7), (4)',
  'VALUES (3), (abs(1)), (7)',
];

const overQueries = [
  'SELECT a UNION ALL VALUES (1), (7)',
  'SELECT 8 UNION SELECT a UNION VALUES (1), (7)',
  'SELECT b FROM t AS q EXCEPT SELECT a',
  'SELECT b FROM t AS q INTERSECT SELECT x FROM u ORDER BY 1 COLLATE NOCASE',
  'SELECT column1 + a FROM (VALUES (1), (7))',
  'SELECT * FROM (VALUES (1), (7) UNION VALUES (3), (4))',
];

const writtenTwice = ['FULL', 'RIGHT'].flatMap((join) => [
  ...[...rowsAlone, ...overQueries].map((query) =>
    `SELECT * FROM t ${join} JOIN u ON a = x WHERE x NOT IN (${query})`),
  ...overQueries.map((query) => `SELECT * FROM t ${join} JOIN u ON a = x WHERE x > (${query})`),
]);

const repeatedValues = [
  'SELECT (VALUES (1), (2)) AS z FROM t WHERE z = 1',
  'SELECT (VALUES (1), (2)) AS z, count(*) FROM t GROUP BY z',
  'SELECT a IN (VALUES (1), (2)) AS z FROM t ORDER BY z + 1',
  'WITH c AS (SELECT a IN (VALUES (1), (2)) AS z FROM t) SELECT * FROM c, c AS d WHERE c.z = d.z',
];

const orderedOutside = [
  'CREATE TABLE kept(p INTEGER PRIMARY KEY, q)',
  'INSERT INTO kept(q) SELECT b FROM t UNION SELECT x FROM u ORDER BY 1 COLLATE NOCASE',
  'SELECT * FROM kept',
  'INSERT INTO kept(q) SELECT b FROM t EXCEPT SELECT q FROM kept WHERE p > 2 ORDER BY 1 COLLATE NOCASE LIMIT 4',
  'SELECT * FROM kept',
];

const changes = [
  'CREATE TABLE kept(p INTEGER PRIMARY KEY, q TEXT, s)',
  'CREATE TRIGGER noted AFTER INSERT ON kept BEGIN INSERT INTO r VALUES (new.p, new.q), (3, 4); END',
  'INSERT INTO kept(q, s) SELECT b, c FROM t UNION SELECT x, y FROM u',
  'SELECT * FROM kept',
  'INSERT INTO kept(q, s) SELECT q, s FROM kept UNION ALL SELECT q, p FROM kept ORDER BY 2 LIMIT 5',
  'SELECT * FROM kept',
  'INSERT OR IGNORE INTO kept VALUES (1, 2, 3), (abs(-40), CAST(4 AS TEXT), 5), (41, random() * 0, 5)',
  'SELECT * FROM kept',
  'INSERT INTO kept SELECT p, s, q FROM kept WHERE p < 3 UNION SELECT 1, 2, 3 ON CONFLICT DO UPDATE SET q = excluded.s',
  'SELECT * FROM kept',
  'SELECT * FROM r',
];

export const plannerCompoundCases = createPlannerCases([
  { name: 'compounds of two queries', statements: pairs, setup: setup },
  { name: 'compounds with a LIMIT', statements: limits, setup: setup },
  { name: 'compounds of many queries', statements: chains, setup: setup },
  { name: 'compounds with rows of VALUES', statements: values, setup: setup },
  { name: 'compounds within an expression', statements: inExpressions, setup: setup },
  { name: 'compounds behind FROM', statements: behindFrom, setup: setup },
  { name: 'copies that a compound makes of a read of a common table', statements: copied, setup: setup },
  { name: 'compounds ordered outside with a query in their LIMIT', statements: outsideLimits, setup: withPlaced },
  { name: 'compounds in a view with a query in their LIMIT', statements: limitViews, setup: withPlaced },
  { name: 'compounds in a condition that a join writes twice', statements: writtenTwice, setup: setup },
  { name: 'compounds of VALUES that stand twice', statements: repeatedValues, setup: setup },
  { name: 'rows of compounds ordered outside for a table', statements: orderedOutside, setup: setup },
  { name: 'rows of compounds for a table', statements: changes, setup: setup },
]);
