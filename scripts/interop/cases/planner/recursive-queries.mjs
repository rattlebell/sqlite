import { createPlannerCases } from '../../planner/sessions.mjs';

// The rows and the plans of common tables that read themselves: in which order the rows wait for their turn, which of
// them are left out, where a LIMIT ends the loop, and at which places of a statement such a table can stand.
//
// None of them has the recursive table on the right side of a LEFT JOIN or FULL JOIN. sqlite3 loses rows there, as the
// README of sqlite_planner says under "A common table on the right side of an outer join".

const family = [
  'CREATE TABLE family(name TEXT PRIMARY KEY, mom TEXT, dad TEXT, born INT, died INT)',
  `INSERT INTO family VALUES ('ann', 'bea', 'carl', 1990, NULL), ('bea', 'dora', 'emil', 1962, NULL),
    ('carl', 'fay', 'gus', 1960, 2015), ('dora', NULL, NULL, 1935, 2001), ('emil', 'hilda', NULL, 1931, NULL),
    ('fay', NULL, 'ivo', 1934, NULL), ('gus', NULL, NULL, 1930, 1999), ('hilda', NULL, NULL, 1905, 1980),
    ('ivo', NULL, NULL, 1908, 1970), ('jan', 'bea', 'carl', 1993, NULL)`,
  'CREATE TABLE org(name TEXT PRIMARY KEY, boss TEXT REFERENCES org, height INT) WITHOUT ROWID',
  `INSERT INTO org VALUES ('ada', NULL, 170), ('bob', 'ada', 180), ('cid', 'ada', 175), ('dan', 'bob', 182),
    ('eve', 'bob', 165), ('fred', 'cid', 171), ('gwen', 'cid', 160), ('hal', 'gwen', 190), ('ida', NULL, 168)`,
  'CREATE INDEX org_boss ON org(boss)',
  'ANALYZE',
];

const levels = (order) => `WITH RECURSIVE under_ada(name, level) AS (VALUES ('ada', 0)
    UNION ALL SELECT org.name, under_ada.level + 1 FROM org JOIN under_ada ON org.boss = under_ada.name ${order})
  SELECT substr('..........', 1, level * 3) || name FROM under_ada`;

const trees = [
  `WITH RECURSIVE works_for_ada(n) AS (
      VALUES ('ada') UNION SELECT name FROM org, works_for_ada WHERE org.boss = works_for_ada.n)
    SELECT avg(height) FROM org WHERE org.name IN works_for_ada`,
  levels(''),
  levels('ORDER BY 2'),
  levels('ORDER BY 2 DESC'),
  levels('ORDER BY 2 DESC, 1 DESC'),
  levels('ORDER BY level DESC, org.name'),
  levels('ORDER BY 2 DESC LIMIT 4'),
  levels('ORDER BY 2 DESC LIMIT 4 OFFSET 2'),
  `WITH RECURSIVE
      parent_of(name, parent) AS (SELECT name, mom FROM family UNION SELECT name, dad FROM family),
      ancestor_of_ann(name) AS (SELECT parent FROM parent_of WHERE name = 'ann'
        UNION ALL SELECT parent FROM parent_of JOIN ancestor_of_ann USING (name))
    SELECT family.name FROM ancestor_of_ann, family
      WHERE ancestor_of_ann.name = family.name AND died IS NULL ORDER BY born`,
  `WITH RECURSIVE path(name, whole) AS (SELECT name, name FROM org WHERE boss IS NULL
      UNION ALL SELECT org.name, whole || '/' || org.name FROM path JOIN org ON org.boss = path.name)
    SELECT * FROM path ORDER BY whole`,
  `SELECT name, (WITH RECURSIVE up(n) AS (SELECT org.name UNION ALL SELECT boss FROM org AS o, up WHERE o.name = up.n)
      SELECT count(*) - 1 FROM up WHERE n IS NOT NULL) AS depth FROM org`,
];

const graph = [
  'CREATE TABLE edge(aa INT, bb INT)',
  'CREATE INDEX edge_aa ON edge(aa)',
  'CREATE INDEX edge_bb ON edge(bb)',
  'INSERT INTO edge VALUES (1, 2), (2, 3), (3, 1), (3, 4), (4, 5), (5, 4), (6, 7), (7, 7), (8, 1), (59, 1), (2, 59)',
  'CREATE TABLE cost(a TEXT, b TEXT, c REAL)',
  "INSERT INTO cost VALUES ('A', 'b', 1), ('b', 'C', 2.5), ('a', 'c', 9), ('c', 'd', 1), ('D', 'A', 1), (NULL, 'a', 0)",
];

const walks = [
  `WITH RECURSIVE nodes(x) AS (SELECT 59 UNION SELECT aa FROM edge JOIN nodes ON bb = x
      UNION SELECT bb FROM edge JOIN nodes ON aa = x)
    SELECT x FROM nodes`,
  'WITH RECURSIVE nodes(x) AS (SELECT 1 UNION SELECT bb FROM edge JOIN nodes ON aa = x) SELECT x FROM nodes',
  'WITH RECURSIVE n(x) AS (SELECT 1 UNION SELECT bb FROM n, edge WHERE aa = x ORDER BY 1 DESC) SELECT x FROM n',
  'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT bb FROM n, edge WHERE aa = x LIMIT 12) SELECT x FROM n',
  `WITH RECURSIVE nodes(x, seen) AS (SELECT 1, ',1,' UNION ALL
      SELECT bb, seen || bb || ',' FROM edge JOIN nodes ON aa = x WHERE instr(seen, ',' || bb || ',') = 0)
    SELECT * FROM nodes`,
  `WITH RECURSIVE pairs(p, q) AS (SELECT aa, bb FROM edge UNION SELECT p, bb FROM pairs JOIN edge ON aa = q)
    SELECT p, count(*) FROM pairs GROUP BY p`,
  // The table of all rows so far compares by the collations of the queries, and the queue by those of the ORDER BY.
  "WITH RECURSIVE r(n) AS (SELECT 'a' UNION SELECT b FROM cost, r WHERE a = n COLLATE NOCASE) SELECT * FROM r",
  `WITH RECURSIVE r(n) AS (SELECT 'a' COLLATE NOCASE UNION SELECT b FROM cost, r WHERE a = n COLLATE NOCASE)
    SELECT * FROM r`,
  `WITH RECURSIVE r(n, c) AS (SELECT 'a', 0 UNION SELECT b, r.c + cost.c FROM cost, r WHERE a = n COLLATE NOCASE
      ORDER BY 1 COLLATE NOCASE DESC, 2 LIMIT 15) SELECT * FROM r`,
  'WITH RECURSIVE r(n) AS (SELECT a FROM cost UNION SELECT b FROM cost, r ORDER BY 1 NULLS LAST) SELECT * FROM r',
  'WITH RECURSIVE r(n) AS (SELECT a FROM cost UNION SELECT b FROM cost, r ORDER BY 1 DESC NULLS FIRST) SELECT * FROM r',
];

const puzzles = [
  `WITH RECURSIVE
      xaxis(x) AS (VALUES (-2.0) UNION ALL SELECT x + 0.2 FROM xaxis WHERE x < 1.2),
      yaxis(y) AS (VALUES (-1.0) UNION ALL SELECT y + 0.2 FROM yaxis WHERE y < 1.0),
      m(iter, cx, cy, x, y) AS (SELECT 0, x, y, 0.0, 0.0 FROM xaxis, yaxis
        UNION ALL SELECT iter + 1, cx, cy, x * x - y * y + cx, 2.0 * x * y + cy FROM m
          WHERE (x * x + y * y) < 4.0 AND iter < 28),
      m2(iter, cx, cy) AS (SELECT max(iter), cx, cy FROM m GROUP BY cx, cy),
      a(t) AS (SELECT group_concat(substr(' .+*#', 1 + min(iter / 7, 4), 1), '') FROM m2 GROUP BY cy)
    SELECT group_concat(rtrim(t), x'0a') FROM a`,
  `WITH RECURSIVE
      input(sud) AS (
        VALUES ('53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79')),
      digits(z, lp) AS (
        VALUES ('1', 1) UNION ALL SELECT CAST(lp + 1 AS TEXT), lp + 1 FROM digits WHERE lp < 9),
      x(s, ind) AS (SELECT sud, instr(sud, '.') FROM input
        UNION ALL SELECT substr(s, 1, ind - 1) || z || substr(s, ind + 1),
            instr(substr(s, 1, ind - 1) || z || substr(s, ind + 1), '.')
          FROM x, digits AS z
          WHERE ind > 0 AND NOT EXISTS (SELECT 1 FROM digits AS lp
            WHERE z.z = substr(s, ((ind - 1) / 9) * 9 + lp, 1)
              OR z.z = substr(s, ((ind - 1) % 9) + (lp - 1) * 9 + 1, 1)
              OR z.z = substr(s, (((ind - 1) / 3) % 3) * 3 + ((ind - 1) / 27) * 27 + lp + ((lp - 1) / 3) * 6, 1)))
    SELECT s FROM x WHERE ind = 0`,
  `WITH RECURSIVE fib(a, b) AS (SELECT 0, 1 UNION ALL SELECT b, a + b FROM fib LIMIT 60) SELECT max(a) FROM fib`,
  `WITH RECURSIVE prime(n, d) AS (SELECT 2, 2 UNION ALL
      SELECT n + (n % d = 0 OR d * d > n), iif(n % d = 0 OR d * d > n, 2, d + 1) FROM prime WHERE n < 60)
    SELECT DISTINCT n FROM prime AS p WHERE d * d > n OR d = n`,
];

const numbers = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE, r REAL)',
  "INSERT INTO t VALUES (1, 2, 'a', 1), (2, 3, 'B', 2), (3, 1, 'b', 2.5), (4, 6, 'A', 4), (5, 6, NULL, NULL)",
  "INSERT INTO t VALUES (6, NULL, 'c', 7)",
  'CREATE INDEX t_b ON t(b)',
  'CREATE TABLE e(x, y)',
  "INSERT INTO e VALUES (1, 2), (1, 3), (2, 4), (3, 4), (4, 1), (4, 5), (5, 6), ('7', 8)",
  'CREATE INDEX e_x ON e(x)',
  'CREATE TABLE big(p, q, w)',
  `WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 200)
    INSERT INTO big SELECT i, i % 7, i % 13 FROM s`,
  'CREATE INDEX big_q ON big(q, w)',
  'ANALYZE',
  `CREATE VIEW reach AS WITH RECURSIVE r(p, q) AS (SELECT x, y FROM e UNION SELECT p, y FROM r JOIN e ON x = q)
    SELECT * FROM r`,
  'CREATE VIEW counted AS WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 5) SELECT n FROM c',
];

const recursion = (queries) => `WITH RECURSIVE c(n) AS (${queries}) SELECT n FROM c`;

// Which queries set the recursion up, which go on with it, and which rows of either are left out.
const queries = [
  'VALUES (1), (2), (3) UNION ALL SELECT n + 3 FROM c WHERE n < 9',
  'SELECT 1 UNION SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT n + 1 FROM c WHERE n < 5',
  'SELECT 1 UNION ALL SELECT 2 UNION SELECT n + 1 FROM c WHERE n < 5 UNION SELECT n * 2 FROM c WHERE n < 9',
  'SELECT 1 UNION SELECT 2 UNION ALL SELECT 1 UNION SELECT n + 2 FROM c WHERE n < 9',
  'SELECT 1 UNION SELECT 2 UNION ALL SELECT 1 UNION SELECT n + 2 FROM c WHERE n < 9 ORDER BY 1 DESC',
  'SELECT a FROM t EXCEPT SELECT 3 UNION SELECT n + 7 FROM c WHERE n < 20',
  'SELECT a FROM t INTERSECT SELECT b FROM t UNION SELECT n + 7 FROM c WHERE n < 20',
  'SELECT DISTINCT b FROM t UNION SELECT DISTINCT b FROM t UNION ALL SELECT n + 7 FROM c WHERE n < 20',
  'SELECT DISTINCT b FROM t UNION ALL SELECT DISTINCT b FROM t UNION SELECT n + 7 FROM c WHERE n < 20',
  `SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 6 UNION ALL SELECT n * 3 FROM c WHERE n < 6
    UNION ALL SELECT n * 5 FROM c, t WHERE n = a ORDER BY 1 LIMIT 40`,
  'SELECT 1 UNION ALL SELECT DISTINCT x FROM c, e WHERE n < 4 LIMIT 30',
  'SELECT 1 UNION SELECT DISTINCT x FROM c, e WHERE n < 4 LIMIT 30',
  'SELECT r FROM t UNION SELECT a FROM t, c',
  "SELECT 'a' UNION SELECT 'A' UNION SELECT t.c FROM t JOIN c ON 1",
  "SELECT 'a' UNION SELECT 'A' UNION ALL SELECT t.c FROM t JOIN c ON t.a = 1 WHERE n = 'A' LIMIT 9",
  "SELECT 'b' UNION ALL SELECT 'A' UNION ALL SELECT t.c FROM t JOIN c ON t.a = 1 WHERE n = 'A' ORDER BY 1 LIMIT 9",
  'SELECT c FROM t WHERE a < 3 UNION SELECT t.c FROM t, c WHERE t.a > 2',
  'SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE 0',
  'SELECT 1 WHERE 0 UNION ALL SELECT n + 1 FROM c',
  'SELECT 1 UNION ALL SELECT n + 1 FROM c NOT INDEXED WHERE n < 5',
].map(recursion);

const limits = [
  'LIMIT 7',
  'LIMIT 7 OFFSET 3',
  'LIMIT 0',
  'LIMIT 1',
  'LIMIT 3 OFFSET 0',
  'LIMIT (SELECT count(*) FROM t) OFFSET (SELECT 2)',
  "LIMIT 'x'",
  'ORDER BY 1 DESC LIMIT 5',
  'ORDER BY 1 LIMIT 5 OFFSET 5',
].map((limit) => recursion(`SELECT 1 UNION ALL SELECT n + 1 FROM c ${limit}`));

const endlessLimits = [
  'LIMIT -1 OFFSET 2',
  'LIMIT -1',
  'LIMIT 3 OFFSET 9',
  'ORDER BY 1 DESC LIMIT -1 OFFSET 2',
].map((limit) => recursion(`SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 5 ${limit}`));

// What the step joins, and the estimates that it goes by.
const steps = [
  'SELECT 1 UNION ALL SELECT n + 1 FROM c LEFT JOIN t ON a = n WHERE n < 9',
  'SELECT 1 UNION SELECT b FROM c RIGHT JOIN t ON a = n',
  'SELECT 1 UNION ALL SELECT n + k FROM c, (SELECT count(*) AS k FROM t) WHERE n < 60',
  'SELECT 1 UNION ALL SELECT k + n FROM (SELECT b, count(*) AS k FROM t GROUP BY b) AS s JOIN c ON s.b = c.n',
  'SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 6 AND EXISTS (SELECT 1 FROM t WHERE a = c.n)',
  'SELECT 1 UNION ALL SELECT (SELECT max(a) + c.n FROM t WHERE b >= c.n) FROM c WHERE n < 60',
  'SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n IN (SELECT b FROM t)',
  "SELECT 1 UNION ALL SELECT value FROM c, json_each(json_array(n + 1, n + 2)) WHERE n < 5 LIMIT 12",
  'SELECT p FROM big WHERE p < 3 UNION SELECT w FROM big, c WHERE q = n',
  'SELECT p FROM big WHERE p < 3 UNION ALL SELECT p FROM big, c, t WHERE q = n AND n > 5 AND t.b = w LIMIT 500',
].map(recursion);

const count = (hint, order) =>
  `WITH RECURSIVE c(n) AS ${hint} (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 5 ${order})`;

const readsOfCount = [
  'SELECT * FROM c AS x, c AS y WHERE x.n < y.n',
  'SELECT * FROM t LEFT JOIN c ON c.n = t.b',
  'SELECT * FROM t FULL JOIN c ON c.n = t.b',
  'SELECT * FROM big JOIN c ON big.q = c.n',
  'SELECT * FROM (SELECT * FROM c UNION SELECT * FROM c WHERE n < 3 ORDER BY 1 DESC)',
  'SELECT (SELECT count(*) FROM c), (SELECT sum(n) FROM c), a FROM t WHERE a IN c',
].map((sql) => `${count('', '')} ${sql}`);

const readsInOrder = ['MATERIALIZED', 'NOT MATERIALIZED'].flatMap((hint) =>
  ['', 'ORDER BY 1', 'ORDER BY 1 DESC'].flatMap((order) =>
    ['SELECT n FROM c ORDER BY n', 'SELECT n FROM t JOIN c ON n = b'].map((sql) => `${count(hint, order)} ${sql}`)));

const valuesOfRecursions = [
  `SELECT a FROM t WHERE a IN (${count('', '')} SELECT n FROM c)`,
  `SELECT a, (${recursion('SELECT t.a UNION ALL SELECT n - 1 FROM c WHERE n > 0 LIMIT 1 OFFSET 1')}) FROM t`,
  `SELECT a, (WITH RECURSIVE c(n) AS (SELECT t.b UNION SELECT y FROM c, e WHERE x = n ORDER BY 1 DESC LIMIT 3 OFFSET 1)
    SELECT group_concat(n) FROM c) FROM t`,
  `SELECT * FROM t WHERE 5 IN (${recursion('SELECT t.b UNION SELECT y FROM c, e WHERE x = n')})`,
  `SELECT * FROM t WHERE EXISTS (${recursion('SELECT t.b UNION SELECT y FROM c, e WHERE x = n')} WHERE n = 5)`,
  `SELECT EXISTS (${recursion('SELECT 1 UNION ALL SELECT n + 2 FROM c')})`,
];

// Where SQLite copies a query, it knows how many rows the recursion gives from the second time on, and builds no index
// for so few.
const copied = [
  `SELECT a, (${recursion('SELECT t.a UNION ALL SELECT q FROM big, c WHERE p = n LIMIT 2')} ORDER BY 1 DESC) AS k
    FROM t WHERE k > 1 AND k < 6`,
];

// At which places of a statement a recursion stands.
const places = [
  'SELECT * FROM counted',
  'SELECT * FROM counted AS x, counted AS y WHERE x.n = y.n + 1',
  'SELECT * FROM reach ORDER BY 1, 2',
  'SELECT * FROM reach AS x JOIN reach AS y ON x.q = y.p WHERE x.p = 1 AND y.q = 6',
  `WITH RECURSIVE c(n) AS (SELECT p FROM big WHERE p < 3 UNION SELECT w FROM big, c WHERE q = n)
    SELECT * FROM c JOIN big ON big.p = c.n`,
  `SELECT * FROM t, (${count('', '')} SELECT n FROM c) WHERE a = n`,
  ...readsOfCount,
  ...readsInOrder,
  ...valuesOfRecursions,
  ...copied,
];

const nested = [
  `${count('', '')}, d(m) AS (SELECT n FROM c UNION ALL SELECT m * 2 FROM d WHERE m < 9) SELECT m FROM d`,
  `${count('', '')}, d(m) AS (SELECT 1 UNION SELECT m + n FROM d, c WHERE m < 9 ORDER BY 1 DESC) SELECT * FROM d`,
  recursion(`WITH RECURSIVE d(m) AS (SELECT 1 UNION ALL SELECT m + 1 FROM d WHERE m < 3)
    SELECT m FROM d UNION ALL SELECT n + (SELECT count(*) FROM d) FROM c WHERE n < 9`),
  // Both parts read the same common table.
  recursion('WITH d(m) AS (SELECT a FROM t LIMIT 2) SELECT m FROM d UNION ALL SELECT n + m FROM c, d WHERE n < 9'),
  recursion(`SELECT 1 UNION ALL SELECT (WITH RECURSIVE d(m) AS (SELECT c.n UNION ALL SELECT m + 1 FROM d LIMIT 3)
    SELECT sum(m) FROM d) FROM c WHERE n < 99`),
  recursion(`SELECT 1 UNION ALL SELECT n + m FROM c,
    (WITH RECURSIVE d(m) AS (SELECT 1 UNION ALL SELECT m + 1 FROM d LIMIT 2) SELECT m FROM d) WHERE n < 5`),
];

const refused = [
  'SELECT 1 UNION ALL SELECT sum(n) FROM c',
  'SELECT 1 UNION ALL SELECT row_number() OVER () FROM c',
  'SELECT 1 UNION ALL SELECT n FROM c GROUP BY n',
  'SELECT 1 UNION ALL SELECT x.n FROM c AS x, c AS y',
  'SELECT 1 UNION ALL SELECT n FROM (SELECT * FROM c)',
  'SELECT 1 UNION ALL SELECT (SELECT n FROM c) FROM t',
  'SELECT n FROM c UNION ALL SELECT 1',
  'SELECT 1 INTERSECT SELECT n FROM c',
  'SELECT 1 EXCEPT SELECT n FROM c',
  'SELECT 1 UNION ALL SELECT n FROM c UNION SELECT n FROM c',
  'SELECT 1 UNION ALL SELECT n, 2 FROM c',
  'SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 5 ORDER BY zz',
  'SELECT 1 UNION ALL SELECT n + 1 FROM c INDEXED BY no',
  'SELECT 1 UNION ALL SELECT rowid + n FROM c WHERE n < 5',
  'SELECT 1 UNION ALL SELECT abs(-9223372036854775808) FROM c',
].map(recursion);

export const plannerRecursiveQueryCases = createPlannerCases([
  { name: 'recursive queries over trees', statements: trees, setup: family },
  { name: 'recursive queries over graphs with circles', statements: walks, setup: graph },
  { name: 'recursive queries that solve puzzles', statements: puzzles },
  { name: 'queries that set a recursion up and go on with it', statements: queries, setup: numbers },
  { name: 'a LIMIT of a recursion', statements: [...limits, ...endlessLimits], setup: numbers },
  { name: 'joins within a recursion', statements: steps, setup: numbers },
  { name: 'places of a recursion', statements: places, setup: numbers },
  { name: 'recursions within each other', statements: nested, setup: numbers },
  { name: 'faults of a recursion', statements: refused, setup: numbers },
]);
