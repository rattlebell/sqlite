import { createChangeCases, takeBack } from '../../planner/change-topics.mjs';
import { rewrittenTables } from '../../planner/rewritten-tables.mjs';
import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// Queries behind FROM that do not go up into the query around them, but that ask their own rows for what this one asks,
// and compute no result that it does not read.

const setup = [
  ...rewrittenTables,
  'CREATE VIEW grouped AS SELECT a, b, c FROM t1 GROUP BY a, b',
  'CREATE VIEW summed AS SELECT q, r, sum(p) OVER (PARTITION BY q) AS s FROM t3',
  `CREATE VIEW ordered AS SELECT q, sum(p) OVER (PARTITION BY q) AS s FROM t3 ORDER BY max(p) OVER (PARTITION BY r)`,
  'CREATE VIEW collated AS SELECT q FROM t3 UNION SELECT 1 ORDER BY 1 COLLATE rtrim',
  'CREATE VIEW counting AS SELECT a, (SELECT count(*) FROM collated WHERE q = 5) AS n FROM t1',
  'CREATE VIEW distinct_x AS WITH c AS (SELECT DISTINCT x FROM t2) SELECT x FROM c',
  'CREATE VIEW rows3 AS VALUES (1), (2), (3)',
  'CREATE VIEW rows3q AS VALUES (1), (2), ((SELECT max(x) FROM t2))',
];

const counted = '(SELECT x, count(*) AS n FROM t2 GROUP BY x)';

const pushed = [
  // Into WHERE, HAVING, or both, the last condition first.
  'SELECT * FROM (SELECT DISTINCT x, y FROM t2) WHERE x = 5',
  'SELECT * FROM grouped WHERE a = 5',
  "SELECT * FROM grouped WHERE a = 5 AND b > '0' AND c IS NOT NULL",
  `SELECT * FROM ${counted} WHERE n = 2`,
  'SELECT * FROM (SELECT x AS a, count(*) AS n FROM t2 GROUP BY x HAVING n > 0) WHERE n = 2 AND a < 9',
  'SELECT * FROM (SELECT max(x) AS m FROM t2) WHERE m = 5',
  'SELECT * FROM (SELECT DISTINCT t2.x, t3.r FROM t2 LEFT JOIN t3 ON p = x) WHERE r = 5',
  'SELECT * FROM (SELECT DISTINCT t2.x, t3.r FROM t2 LEFT JOIN t3 ON p = x) WHERE r IS NULL',
  'SELECT * FROM (SELECT DISTINCT t2.x, t3.r FROM t2 JOIN t3 ON p = x WHERE x < 99) WHERE r = 5 AND x = 5',
  'SELECT * FROM (SELECT t2.x, t3.r FROM t2 LEFT JOIN t3 ON p = x UNION SELECT 1, 2) WHERE x = 5',
  'SELECT * FROM (SELECT DISTINCT a.x, b.x AS bx FROM t2 AS a, t2 AS b) WHERE x = bx AND x = 39',
  // Each kind of condition, with queries and constants.
  'SELECT * FROM (SELECT DISTINCT x, y FROM t2) WHERE x NOT NULL AND x BETWEEN 1 AND 9',
  "SELECT * FROM (SELECT DISTINCT x, y FROM t2) WHERE x IN (5, 39) AND y LIKE '3%'",
  'SELECT * FROM (SELECT DISTINCT x, y FROM t2) WHERE CASE WHEN x = 5 THEN 1 ELSE x = 1 END',
  "SELECT * FROM (SELECT DISTINCT x, y FROM t2) WHERE (x, y) = (5, '5')",
  "SELECT * FROM (SELECT DISTINCT x, y FROM t2) WHERE x || '' = '5'",
  `SELECT * FROM ${counted} WHERE x = (SELECT max(q) FROM t3 WHERE q < 9)`,
  `SELECT * FROM ${counted} AS s WHERE x IN (SELECT q FROM t3)`,
  `SELECT * FROM ${counted} AS s WHERE EXISTS (SELECT 1 FROM t3 WHERE q = s.x)`,
  `SELECT * FROM ${counted} AS s WHERE x IN (5, 6) OR n = 1`,
  `SELECT * FROM ${counted} AS s, t1 WHERE x = 5 AND a = x AND n > a - 9`,
  `SELECT * FROM ${counted} WHERE 0`,
  `SELECT * FROM ${counted} WHERE 1`,
  `SELECT * FROM ${counted} WHERE x = 5 AND 0`,
  'SELECT * FROM (SELECT 5 AS f, x, count(*) AS n FROM t2 GROUP BY x) WHERE f = 6',
  'SELECT * FROM (SELECT 5 AS f, x, count(*) AS n FROM t2 GROUP BY x) WHERE f = 5',
  `SELECT * FROM (SELECT x, count(*) AS n, (SELECT max(q) FROM t3 WHERE q < x) AS m FROM t2 GROUP BY x) WHERE m = 5`,
  `SELECT a, (SELECT n FROM ${counted} WHERE x = a) FROM t1`,
  `SELECT a, (SELECT n FROM ${counted} WHERE x = 5 AND n < 9) FROM t1`,
  // Two reads of a view share its rows only where neither has a condition of its own.
  'SELECT * FROM grouped AS o, grouped AS i WHERE o.a = i.a AND i.a = 5',
  'SELECT * FROM grouped AS o, grouped AS i WHERE o.a = i.a',
  'SELECT * FROM grouped AS o, grouped AS i WHERE o.a = 5',
  // Each query of a compound gets it.
  'SELECT * FROM (SELECT x, y FROM t2 INTERSECT SELECT a, b FROM t1) WHERE x = 5',
  'SELECT * FROM (SELECT x, y FROM t2 EXCEPT SELECT a, b FROM t1) WHERE x = 5',
  'SELECT * FROM (SELECT x, count(*) FROM t2 GROUP BY x UNION ALL SELECT a, b FROM t1) WHERE x = 5',
  'SELECT * FROM (SELECT DISTINCT x, y FROM t2 UNION ALL SELECT a, b FROM t1) WHERE x = 5',
  // A value that fails for a row that is left out is not computed for it.
  `SELECT e FROM (SELECT p, abs(-9223372036854775807 - (max(p) = 5)) AS e FROM t3 GROUP BY p) WHERE p = 1`,
];

// Each one keeps its condition for that with the number beside it in the text before `pushDownWhereTerms`, or because
// one of `sqlite3ExprIsSingleTableConstraint` is against it. Beside most of them stands one that goes down.
const kept = [
  ['(2)', 'WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 9) SELECT * FROM c WHERE i = 5'],
  ['past (2)', `WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < 9),
    d AS (SELECT i, count(*) FROM c GROUP BY i) SELECT * FROM d WHERE i = 5`],
  ['(3)', 'SELECT * FROM (SELECT x, y FROM t2 ORDER BY x LIMIT 4) WHERE x = 5'],
  ['(3)', 'SELECT * FROM (SELECT x, y FROM t2 GROUP BY x LIMIT -1) WHERE x = 5'],
  ['(4)', `SELECT * FROM t1 LEFT JOIN ${counted} ON x = a WHERE n IS NULL`],
  ['past (4)', `SELECT * FROM t1 LEFT JOIN ${counted} ON x = 5`],
  ['past (4)', `SELECT * FROM t1 LEFT JOIN ${counted} ON x = a AND x = 5 WHERE x IS NULL`],
  ['a LEFT JOIN that is a plain one', `SELECT * FROM t1 LEFT JOIN ${counted} ON x = a WHERE x = 5`],
  ['(5)', `SELECT * FROM ${counted} LEFT JOIN t1 ON x = a AND x = 5`],
  ['past (5)', `SELECT * FROM ${counted} LEFT JOIN t1 ON x = a AND x = 5 WHERE x < 9`],
  ['past (5)', `SELECT * FROM ${counted} JOIN t1 ON x = a AND x = 5`],
  ['(6a)', `SELECT * FROM (SELECT q, sum(p) OVER (PARTITION BY q), max(p) OVER (PARTITION BY r) FROM t3)
    WHERE q = 5`],
  ['past (6a)', `SELECT * FROM (SELECT q, sum(p) OVER (PARTITION BY q), max(p) OVER (PARTITION BY q ORDER BY r)
    FROM t3) WHERE q = 5`],
  ['(6a)', `SELECT * FROM (SELECT q, sum(p) OVER (PARTITION BY q, r), max(p) OVER (PARTITION BY r, q) FROM t3)
    WHERE q = 5`],
  ['(6b)', `SELECT * FROM (SELECT q, sum(p) OVER (PARTITION BY q) FROM t3 UNION ALL SELECT x, y FROM t2)
    WHERE q = 5`],
  ['(6)', 'SELECT * FROM (SELECT q, sum(p) OVER () FROM t3) WHERE q = 5'],
  ['(6)', 'SELECT * FROM (SELECT q, sum(p) OVER (ORDER BY q) FROM t3) WHERE q = 5'],
  ['(6c)', 'SELECT * FROM summed WHERE r = 5'],
  ['(6c)', 'SELECT * FROM summed WHERE s = 5'],
  ['(6c)', 'SELECT * FROM summed WHERE q = 5 AND r = 5'],
  ['past (6c)', 'SELECT * FROM summed WHERE q = 5'],
  ['past (6c)', 'SELECT * FROM summed WHERE abs(q) = 5'],
  ['past (6c)', 'SELECT * FROM (SELECT x + 0 AS xx, sum(z) OVER (PARTITION BY x + 0) FROM t2) WHERE xx = 5'],
  ['past (6c)', "SELECT * FROM (SELECT x, sum(z) OVER (PARTITION BY w), w FROM t2) WHERE w = 'a'"],
  ['(6c)', "SELECT * FROM (SELECT x, sum(z) OVER (PARTITION BY w), w FROM t2) WHERE w = 'a' COLLATE BINARY"],
  ['(7)', `WITH c AS MATERIALIZED ${counted} SELECT * FROM c WHERE x = 5`],
  ['(7)', `WITH c AS ${counted} SELECT * FROM c, c AS d WHERE c.x = 5 AND d.n = c.n`],
  ['past (7)', `WITH c AS ${counted} SELECT * FROM c WHERE x = 5`],
  ['past (7)', `WITH c AS NOT MATERIALIZED ${counted} SELECT * FROM c, c AS d WHERE c.x = 5 AND d.n = c.n`],
  ['(8)', 'SELECT * FROM (SELECT x, w FROM t2 UNION SELECT a, b FROM t1) WHERE x = 5'],
  ['(8)', 'SELECT * FROM (SELECT x, y FROM t2 UNION SELECT a, b COLLATE NOCASE FROM t1) WHERE x = 5'],
  ['past (8)', 'SELECT * FROM (SELECT x, y FROM t2 UNION SELECT a, b FROM t1) WHERE x = 5'],
  ['(9)', `SELECT * FROM t1 JOIN t3 ON a = q RIGHT JOIN t2 ON t2.x = a
    JOIN (SELECT x AS xx, count(*) AS n FROM t2 GROUP BY x) ON xx = 5`],
  ['past (9)', `SELECT * FROM t1 JOIN t3 ON a = q RIGHT JOIN t2 ON t2.x = a
    JOIN (SELECT x AS xx, count(*) AS n FROM t2 GROUP BY x) WHERE xx = 5`],
  ['(10)', `SELECT * FROM t1 RIGHT JOIN ${counted} ON x = a WHERE x = 5`],
  ['(10)', `SELECT * FROM t1 RIGHT JOIN ${counted} ON x = a WHERE x = 5 AND a IS NULL`],
  ['(10)', `SELECT * FROM t1 FULL JOIN ${counted} ON x = a WHERE n > 1`],
  ['a RIGHT JOIN that is a plain one', `SELECT * FROM ${counted} RIGHT JOIN t1 ON x = a WHERE x = 5`],
  // The text has this one, but nothing in SQLite checks it.
  ['past (11)', 'SELECT * FROM t1 LEFT JOIN (VALUES (1), (2)) ON column1 IN (SELECT x FROM t2)'],
  ['past (11)', 'SELECT DISTINCT 1 FROM t1 LEFT JOIN (VALUES (1), (2)) ON column1 IN (SELECT x FROM t2)'],
  ['(13)', "SELECT * FROM (SELECT DISTINCT x, z FROM t2) WHERE typeof(z) = 'integer'"],
  ['(13)', "SELECT * FROM (SELECT DISTINCT x, z FROM t2) WHERE x = 5 AND typeof(z) = 'integer' AND z < 9"],
  ['(13)', "SELECT * FROM (SELECT DISTINCT x, w FROM t2) WHERE w = 'a' COLLATE BINARY"],
  ['(13)', "SELECT * FROM (SELECT x, y FROM t2 EXCEPT SELECT a, b FROM t1) WHERE typeof(x) = 'integer'"],
  ['(13)', "SELECT * FROM (SELECT DISTINCT x, y FROM t2 UNION ALL SELECT a, b FROM t1) WHERE typeof(x) = 'integer'"],
  ['(13) for a constant in the place of a column', 'SELECT * FROM (SELECT DISTINCT p, q FROM t3) WHERE p = 5 AND p + 1'],
  ['(13) for a constant in the place of a column', `SELECT * FROM (SELECT DISTINCT q FROM summed) WHERE q = 5
    AND (q, q) <> (0, 1)`],
  ['past (13)', 'SELECT * FROM (SELECT DISTINCT x, z FROM t2) WHERE z = 5'],
  ['past (13)', "SELECT * FROM (SELECT DISTINCT x, w FROM t2) WHERE w = 'a'"],
  ['past (13)', 'SELECT * FROM (SELECT x, y FROM t2 EXCEPT SELECT a, b FROM t1) WHERE x + 0 = 5'],
  ['a value that can change', `SELECT * FROM ${counted} WHERE random() IS NOT NULL AND x = 5`],
];

const ofQ = 'sum(p) OVER (PARTITION BY q)';
const ofR = 'max(p) OVER (PARTITION BY r)';

// (6a) counts the windows of an ORDER BY that nobody sees too, and (6) and (6c) those alone that are left.
const omittedOrders = [
  `SELECT s FROM (SELECT q, ${ofQ} AS s FROM t3 ORDER BY ${ofR}) WHERE q = 5 ORDER BY s`,
  `SELECT v.s FROM (SELECT q, ${ofQ} AS s FROM t3 ORDER BY ${ofR}) AS v, t2 WHERE v.q = 5 AND x = q`,
  `SELECT s FROM (SELECT q, ${ofQ} AS s FROM t3 ORDER BY max(p) OVER ()) WHERE q = 5 ORDER BY s`,
  `SELECT * FROM (SELECT DISTINCT q, r FROM t3 ORDER BY max(p) OVER (PARTITION BY q), max(p) OVER ())
    WHERE q = 5 ORDER BY r`,
  // A view has the windows that are written in it at each place that reads it.
  'SELECT v.s FROM ordered AS v, t2 WHERE v.q = 5 AND x = q',
  'SELECT v.s, w.s FROM ordered AS v, ordered AS w WHERE v.q = 5 AND w.q = 6',
  'SELECT u.x, v.s FROM ordered AS v, (SELECT x FROM t2 UNION ALL SELECT a FROM t1) AS u WHERE v.q = 5',
  // The same partitions, or one ORDER BY that stays.
  `SELECT s FROM (SELECT q, ${ofQ} AS s FROM t3 ORDER BY max(p) OVER (PARTITION BY q ORDER BY r))
    WHERE q = 5 ORDER BY s`,
  `SELECT s FROM (SELECT q, ${ofQ} AS s FROM t3 ORDER BY ${ofR}) WHERE q = 5`,
  'SELECT * FROM (SELECT DISTINCT q, r FROM t3 ORDER BY max(p) OVER ()) WHERE q = 5 ORDER BY r',
];

// The query around a compound that orders it outside asks for the condition as well. Where a loop runs it many times it
// can search the rows of the compound, unless these are others each time.
const orderedOutside = [
  'SELECT a FROM t1 WHERE 1 IS (SELECT count(*) FROM collated WHERE q = 5)',
  'SELECT a, (SELECT 1 FROM collated WHERE q = 5 GROUP BY 1) FROM t1',
  'SELECT a, (SELECT count(*) FROM (SELECT q FROM t3 EXCEPT SELECT 1 ORDER BY 1 COLLATE rtrim) WHERE q = 5) FROM t1',
  `SELECT a, (SELECT count(*) FROM (SELECT q FROM t3 WHERE p < a UNION SELECT 1 ORDER BY 1 COLLATE rtrim) WHERE q = 5)
    FROM t1`,
  'SELECT a, (SELECT count(*) FROM collated AS s WHERE s.q = a) FROM t1',
  // The expression goes up out of a view.
  'SELECT n FROM counting',
  'SELECT max(n) FROM counting',
  // Rows of VALUES are the same each time.
  'SELECT a, (SELECT count(*) FROM (VALUES (1), (2), (3) UNION SELECT q FROM t3) WHERE column1 = 1) FROM t1',
  'SELECT a, (SELECT count(*) FROM (SELECT q FROM t3 UNION ALL VALUES (1), (2), (3)) WHERE q = 1) FROM t1',
];

const isIn = 'column1 IN (SELECT q FROM t3)';

// Rows of VALUES are asked too where SQLite has them as a query, and that is what it reads several constant ones by.
const overValues = [
  `SELECT max(column1) FROM (VALUES (1), (2)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES (1), (2), ((SELECT max(x) FROM t2))) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES (1), (2) UNION ALL SELECT x FROM t2) WHERE ${isIn}`,
  'SELECT max(x) FROM (SELECT x FROM t2 UNION ALL VALUES (1), (2)) WHERE x IN (SELECT q FROM t3)',
  `SELECT max(column1) FROM (VALUES (1), (2) UNION ALL VALUES (4), (5)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES (1), (2) UNION ALL VALUES (4)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES (1), (2) UNION VALUES (4), (2)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES (random()), (2) UNION ALL SELECT x FROM t2) WHERE ${isIn} AND column1 < 99`,
  `SELECT max(column1) FROM (VALUES ((SELECT 1)), (2)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES ((SELECT 1)), (2), (3)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (SELECT x AS column1 FROM t2 UNION ALL VALUES ((SELECT 1)), (2), (3)) WHERE ${isIn}`,
  `SELECT max(column1) FROM (VALUES (1, 2), (2, 3), ((SELECT max(x) FROM t2), 4)) WHERE ${isIn} AND column2 > 2`,
  `SELECT max(column1) FROM rows3 WHERE ${isIn}`,
  `SELECT max(column1) FROM rows3q WHERE ${isIn}`,
];

// Rows that are queries of their own never ask for a condition, but each of them has a copy of it. A common table that
// the copies read is filled once for all its reads then, and a view that got a condition shares its rows with no other
// read of it.
const uncheckedCopies = [
  'SELECT 1 FROM (VALUES (1, 1 COLLATE rtrim), (2, 2)) WHERE (SELECT max(p) FROM t3 JOIN distinct_x)',
  'SELECT column2 FROM (VALUES (1, 1), (2, 2 COLLATE rtrim)) WHERE column1 = (SELECT max(p) FROM t3 JOIN distinct_x)',
  `SELECT 1 FROM (VALUES (1, 1 COLLATE rtrim), (2, 2)) WHERE column1 = 1 AND EXISTS (SELECT 1 FROM distinct_x)
    AND column2 = 1`,
  'SELECT 1 FROM rows3q WHERE (SELECT max(p) FROM t3 JOIN distinct_x)',
  // Each row of its own reads one too, in the place of its column.
  `WITH c AS (SELECT DISTINCT x FROM t2) SELECT 1 FROM (VALUES (1, (SELECT max(x) FROM c)), (2, 2 COLLATE rtrim))
    WHERE column2 = 1`,
  `WITH c AS (SELECT DISTINCT x FROM t2) SELECT 1 FROM (VALUES (1, (SELECT max(x) FROM c)), (2, 2 COLLATE rtrim))
    WHERE column1 = 1`,
  'SELECT count(*) FROM rows3q AS u, rows3q AS v, rows3q AS w WHERE v.column1 = 2',
  'SELECT count(*) FROM rows3q AS u, rows3q AS v, rows3q AS w',
  // Rows from a routine ask for it once, and so does a single one.
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (VALUES (1), (2)) ON (SELECT max(p) FROM t3 JOIN distinct_x)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (VALUES (1), (2)) AS v ON v.column1 = (SELECT max(p) FROM t3 JOIN distinct_x)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (VALUES (1)) AS v ON v.column1 = (SELECT max(p) FROM t3 JOIN distinct_x)',
  'SELECT 1 FROM (VALUES (1, 1 COLLATE rtrim), (2, 2) LIMIT 5) WHERE (SELECT max(p) FROM t3 JOIN distinct_x)',
];

// The copy of an IN has the number of the first one, so that its rows are used again, also where the view that it goes
// into gets new numbers for its own queries at each place that writes the statement. A look among the rows comes behind
// a loop over them here, so that the loop fills the Bloom filter.
const copiedSets = [
  `SELECT * FROM ${counted} WHERE x IN (SELECT q FROM t3)`,
  'SELECT * FROM (SELECT p, r FROM t3 GROUP BY p) WHERE p IN (SELECT a FROM t1)',
  'SELECT * FROM (SELECT p, r FROM t3 ORDER BY r LIMIT 99) WHERE p IN (SELECT a FROM t1)',
  'SELECT json_group_array(p) FROM (SELECT p, r FROM t3 ORDER BY r) WHERE p IN (SELECT 1)',
  'SELECT json_group_array(p) FROM (SELECT p, r FROM t3 ORDER BY r) WHERE p NOT IN (SELECT 1)',
  'SELECT * FROM grouped WHERE a IN (SELECT q FROM summed)',
  // The query that orders these from outside has the number that it has where the condition is written.
  'SELECT * FROM grouped WHERE a IN (SELECT 5 UNION SELECT 6 ORDER BY 1 COLLATE nocase)',
  `SELECT (SELECT count(*) FROM (SELECT a FROM grouped WHERE (SELECT 5 UNION SELECT 6 ORDER BY 1 COLLATE nocase)
    LIMIT 9)) AS n ORDER BY n`,
  `SELECT (SELECT count(*) FROM (SELECT a FROM grouped WHERE
    (SELECT m FROM (SELECT 5 AS m UNION SELECT 6 ORDER BY 1 COLLATE nocase LIMIT 5), t3) LIMIT 9)) AS n ORDER BY n`,
];

// A loop over a set takes those of its columns alone that a key has, in the order of the key. Such a cut set is asked
// as often as the whole one.
const cutSets = [
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT p FROM t3) AS s ON (1, s.p) IN (SELECT 1, 1)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT p FROM t3) AS s ON (s.p, 1) IN (SELECT 1, 1)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT p FROM t3) AS s ON (1, s.p) IN (VALUES (1, 1), (5, 5))',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT p FROM t3) AS s ON (1, s.p) IN (SELECT a, b FROM t1 WHERE a > 0)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT x, y FROM t2) AS s ON (s.x, s.y) IN (SELECT 5, 5)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT x, y FROM t2) AS s ON (s.x, 1, s.y) IN (SELECT 5, 1, 5)',
  'SELECT * FROM (SELECT DISTINCT q, r FROM t3) WHERE (r, 1, q) IN (SELECT a, 1, c FROM t1 WHERE d > 0)',
  'SELECT * FROM grouped WHERE (1, a) IN (SELECT 1, q FROM t3 WHERE r > 0)',
  // Only the whole set is asked twice where the condition stays up, or where it is no key.
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT p FROM t3) AS s ON (1, s.p) NOT IN (SELECT 1, 1)',
  'SELECT DISTINCT 1 FROM t1 LEFT JOIN (SELECT p FROM t3) AS s ON (1, s.p) IN (SELECT 1, 1 UNION SELECT 5, 5)',
  'SELECT * FROM t3 WHERE (1, p) IN (SELECT 1, 1)',
  'SELECT * FROM (SELECT DISTINCT q, r FROM t3) WHERE q IN (SELECT a FROM t1 WHERE (1, a) IN (SELECT 1, 1))',
];
const changesWithSets = [
  `INSERT INTO t3(p, q) VALUES (200, 5) RETURNING (SELECT max(b) FROM grouped WHERE a IN (SELECT q FROM summed))`,
  `INSERT INTO t3(p, q) VALUES (5, 7) ON CONFLICT DO UPDATE
    SET q = (SELECT max(b) FROM grouped WHERE a IN (SELECT q FROM summed))`,
];

const unread = [
  'SELECT a FROM (SELECT a, b, c FROM t1 ORDER BY b LIMIT 9)',
  'SELECT b FROM (SELECT a, b, c FROM t1 ORDER BY 1 LIMIT 9)',
  'SELECT b FROM (SELECT a, b, c FROM t1 ORDER BY a + c LIMIT 9)',
  'SELECT 1 FROM (SELECT a, b FROM t1 LIMIT 9)',
  'SELECT count(*) FROM (SELECT a, b FROM t1 LIMIT 9)',
  'SELECT y FROM t1 CROSS JOIN (SELECT x, y, (SELECT max(q) FROM t3 WHERE q < x) FROM t2 LIMIT 9) WHERE a = 5',
  'SELECT a FROM (SELECT a, b, (SELECT max(q) FROM t3) AS m FROM t1 LIMIT 9)',
  'SELECT x FROM (SELECT x, y FROM t2 UNION ALL SELECT a, b FROM t1 LIMIT 9)',
  'SELECT x FROM (SELECT x, y FROM t2 UNION ALL SELECT a, b FROM t1 ORDER BY 2 LIMIT 9)',
  'SELECT v.b FROM (SELECT a, b, c FROM t1 LIMIT 9) AS v, (SELECT a, b, c FROM t1 LIMIT 9) AS w WHERE v.a = w.a',
  'SELECT x FROM t3 LEFT JOIN (SELECT x, y, z FROM t2 LIMIT 9) ON x = q',
  // The value of one that nobody reads can fail.
  `SELECT b FROM (SELECT b, ${FAILING} AS f FROM t1 LIMIT 9) WHERE b > '0'`,
  `SELECT count(*) FROM (SELECT ${FAILING} FROM t1 LIMIT 9)`,
  `SELECT column1 FROM (VALUES (1, (SELECT 1)), (2, ${FAILING}))`,
  `SELECT x FROM (SELECT x, ${FAILING} FROM t2 UNION ALL VALUES (1, ${FAILING}))`,
  // SQLite puts NULL in its place but keeps what stands below it, and with that each join that it reads.
  'SELECT t1.a FROM t1 RIGHT JOIN (SELECT o.x + t3.r FROM t2 AS o LEFT JOIN t3 ON p = o.x) ON 0',
  'SELECT t1.a FROM t1 RIGHT JOIN (SELECT t3.r FROM t2 AS o LEFT JOIN t3 ON p = o.x) ON 0',
  'SELECT t1.a FROM t1 RIGHT JOIN (SELECT (SELECT t3.r) FROM t2 AS o LEFT JOIN t3 ON p = o.x) ON 0',
];

// All results of these are computed.
const read = [
  'SELECT a FROM (SELECT DISTINCT a, b FROM t1 LIMIT 9)',
  'SELECT a FROM (SELECT a, max(b) FROM t1 GROUP BY a LIMIT 9)',
  'SELECT a FROM (SELECT a, max(b) OVER () AS m FROM t1 LIMIT 9)',
  'SELECT x FROM (SELECT x, y FROM t2 UNION SELECT a, b FROM t1 LIMIT 9)',
  'WITH c AS (SELECT x, y, w FROM t2 LIMIT 9) SELECT y FROM c',
  'SELECT t1.a, (SELECT s.x FROM (SELECT x, y || t1.a FROM t2 LIMIT 1) AS s) FROM t1',
  // Constant rows of VALUES come from one routine, which computes each of them whole. A row with a COLLATE is none.
  `SELECT column1 FROM (VALUES (1, 2), (2, ${FAILING}), (3, 4))`,
  `SELECT column1 FROM (VALUES (1, 2 COLLATE nocase), (2, ${FAILING}), (3, 4))`,
  `SELECT column1 FROM (VALUES (1, ${FAILING} COLLATE nocase), (2, 3), (3, 4))`,
  `SELECT x FROM (SELECT x, y FROM t2 UNION ALL VALUES (1, 2), (2, ${FAILING}), (3, 4))`,
];

// Results past the first 63 are read together.
const wide = Array.from({ length: 70 }, (_, i) => `${i} + x AS c${i}`).join(', ');
const ofWide = [0, 61, 62, 63, 64, 69].map((i) => `SELECT c${i} FROM (SELECT ${wide} FROM t2 LIMIT 3)`);

// A condition that goes down puts an AND above those of the query, or of its groups, which have 1,000 levels at most
// together. One that is a column alone is as high as the value in its place, with a COLLATE around it.
const few = '(SELECT a FROM t1 WHERE a < 9 UNION ALL SELECT max(x) FROM t2)';
const highConditions = [
  [`SELECT * FROM ${few} WHERE ?`, 998],
  ['SELECT * FROM (SELECT a FROM t1 UNION ALL SELECT max(x) FROM t2) WHERE ?', 999],
  ['SELECT * FROM (SELECT a FROM t1 UNION ALL SELECT max(x) FROM t2 HAVING max(x)) WHERE ?', 998],
  ['SELECT * FROM (SELECT a FROM t1 GROUP BY a HAVING count(*) > 0) WHERE ?', 998],
  ['SELECT * FROM (SELECT o.a FROM t1 AS o JOIN t1 AS p ON o.b = p.b UNION ALL SELECT max(x) FROM t2) WHERE ?', 998],
  [`SELECT * FROM t3 LEFT JOIN ${few} AS s ON s.?`, 997],
  // Beside a plain 0 none of them is left.
  [`SELECT * FROM ${few} WHERE a > 0 AND ? AND 0`, 996],
  // Below that the query has a condition of one that goes up into it.
  [`SELECT * FROM (SELECT a FROM (SELECT a FROM t1 WHERE a < 9) WHERE a < 8 UNION ALL SELECT max(x) FROM t2)
    WHERE ?`, 997],
  ['SELECT 1 FROM (SELECT ? AS n FROM t1 WHERE a < 9 UNION ALL SELECT max(x) FROM t2) WHERE n', 997],
  ['SELECT 1 FROM (SELECT ? AS n FROM t1 UNION ALL SELECT max(x) FROM t2) WHERE n', 998],
].flatMap(([query, most]) => [most, most + 1].map((count) => query.replace('?', `a${' + 1'.repeat(count)}`)));
const allOf = (count, condition) => Array(count).fill(condition).join(' AND ');
const manyConditions = [
  ['(SELECT DISTINCT a FROM t1 WHERE a < 9)', 'a > 0', 998],
  ['(SELECT DISTINCT a FROM t1 WHERE a < 9) AS s', 's.a > 0', 997],
  ['(SELECT DISTINCT a FROM t1 WHERE a < 9)', 'a NOT BETWEEN 5 AND 6', 997],
  ['(SELECT a FROM t1 GROUP BY a HAVING count(*) > 0)', 'a > 0', 998],
  ['(SELECT a FROM t1 GROUP BY a HAVING count(*) > 0)', 'a IN (SELECT x FROM t2 WHERE x > 0)', 996],
].flatMap(([query, condition, most]) =>
  [most, most + 1].map((count) => `SELECT * FROM ${query} WHERE ${allOf(count, condition)}`));
// A query that stands in several places of a plan takes the conditions once at each.
const inPlaces = `(SELECT a FROM (SELECT DISTINCT a FROM t1 WHERE a${' + 1'.repeat(200)}) WHERE ${allOf(440, 'a > 0')})`;
const highInPlaces = [`SELECT q FROM t3 WHERE ${inPlaces} BETWEEN p AND q`,
  `SELECT sum(q) OVER (ORDER BY ${inPlaces}) FROM t3`, `SELECT q FROM t3 WHERE q IN ${inPlaces} OR p IN ${inPlaces}`];

const changes = [
  `UPDATE t3 SET r = n FROM ${counted} WHERE x = q AND x = 5`,
  'UPDATE t3 SET r = n FROM (SELECT x, count(*) AS n, max(y) FROM t2 GROUP BY x) WHERE x = p',
  `INSERT INTO t3(q, r) SELECT x, n FROM ${counted} WHERE x > 5`,
  `DELETE FROM t3 WHERE q IN (SELECT x FROM ${counted} WHERE n = 2)`,
  ...changesWithSets,
];

export const plannerNarrowedQueryCases = [
  ...createPlannerCases([
    { name: 'conditions that go into a query behind FROM', statements: pushed, setup },
    { name: 'conditions that stay outside', statements: kept.map(([, statement]) => statement), setup },
    { name: 'conditions on a query that lost its ORDER BY', statements: omittedOrders, setup },
    { name: 'conditions on a compound that is ordered outside', statements: orderedOutside, setup },
    { name: 'conditions over rows of VALUES', statements: overValues, setup },
    { name: 'conditions that rows of VALUES never ask for', statements: uncheckedCopies, setup },
    { name: 'sets that a query and one behind its FROM ask for', statements: copiedSets, setup },
    { name: 'sets that a query and one behind its FROM ask for by some columns', statements: cutSets, setup },
    { name: 'results that nobody reads', statements: [...unread, ...ofWide], setup },
    { name: 'results that nobody reads and that are computed', statements: read, setup },
    { name: 'conditions that go down to high ones', statements: highConditions, setup },
    { name: 'conditions that go down in great number', statements: [...manyConditions, ...highInPlaces], setup },
  ]),
  ...createChangeCases([
    { name: 'conditions of a change that go down', statements: takeBack(changes), setup, tables: ['t3'] },
  ]),
];
