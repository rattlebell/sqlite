import { encodings } from '../../layouts.mjs';
import { compareStatements, createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';
import { encodeStatement } from '../../syntax/questions.mjs';
import { buildEdgeValues, collations, toSqlLiteral } from '../../values.mjs';

// Each kind of expression, on both sides: over the pairs of the edge values, and by hand where the random statements do
// not come.

// Each encoding takes a third of the pairs, so that the case stays quick.
const buildPairs = (encoding) =>
{
  const values = buildEdgeValues(encoding).map((word) => `(${toSqlLiteral(word)})`);

  return [
    'CREATE TABLE edges(a)',
    `INSERT INTO edges VALUES ${values.join(', ')}`,
    'CREATE TABLE pairs(a, b, i INTEGER, r REAL, x TEXT, n TEXT COLLATE NOCASE)',
    `INSERT INTO pairs SELECT l.a, r.a, r.a, r.a, r.a, r.a FROM edges AS l, edges AS r
      WHERE (l.rowid + r.rowid) % ${encodings.length} = ${encodings.indexOf(encoding)}`,
  ];
};

const comparisons = ['=', '<>', '<', '<=', '>', '>=', 'IS', 'IS NOT'];
const operators = ['+', '-', '*', '/', '%', '&', '|', '<<', '>>', '||', 'AND', 'OR'];
const columns = ['b', 'i', 'r', 'x', 'n'];

const pairs = [
  ...operators.map((operator) => `SELECT a ${operator} b FROM pairs`),
  ...comparisons.map((comparison) =>
    `SELECT ${columns.map((column) => `a ${comparison} ${column}`).join(', ')}, i ${comparison} x FROM pairs`),
  ...comparisons.map((comparison) => `SELECT (a, 1) ${comparison} (b, 2), (1, i) ${comparison} (1, a) FROM pairs`),
  ...collations.map((collation) => `SELECT x = a COLLATE ${collation}, a COLLATE ${collation} < b FROM pairs`),
  'SELECT a FROM pairs WHERE a',
  'SELECT a FROM pairs WHERE NOT a',
  'SELECT a, b FROM pairs WHERE a < b OR a IS NULL',
  'SELECT a, b FROM pairs WHERE NOT (a < b AND i > r)',
  'SELECT a, b FROM pairs WHERE NOT (a BETWEEN i AND b)',
  'SELECT a, b FROM pairs WHERE (a, i) < (b, r)',
  'SELECT a, b FROM pairs WHERE a NOT IN (b, i, NULL)',
  "SELECT a FROM pairs WHERE a IN (1, '1', 2.5, 'a')",
  'SELECT a BETWEEN b AND i, i NOT BETWEEN a AND r, n BETWEEN a AND a FROM pairs',
  'SELECT a IN (b), a IN (b, i), r IN (a, x), a NOT IN (b, NULL) FROM pairs',
  "SELECT a IN (1, '1', 'a'), i IN (1, '1', 'a'), r IN (1, '1', 'a'), x IN (1, 1.0, 'a'), n IN (0, 1, 'A') FROM pairs",
  'SELECT a IN (NULL, 1, 2), a NOT IN (1, 2, NULL), a IN () FROM pairs',
  'SELECT CASE a WHEN b THEN 1 WHEN i THEN 2 WHEN n THEN 3 END, CASE WHEN a THEN b ELSE i END FROM pairs',
  'SELECT iif(a, b, i), iif(a, b), coalesce(a, b, i), nullif(a, n), min(a, n), max(n, a, r) FROM pairs',
  'SELECT -a, ~a, +a, NOT a, a IS NULL, a IS NOT NULL, a IS TRUE, a IS NOT TRUE, a IS FALSE, a IS NOT FALSE FROM pairs',
  'SELECT CAST(a AS INTEGER), CAST(a AS REAL), CAST(a AS NUMERIC), CAST(a AS TEXT), CAST(a AS BLOB) FROM pairs',
];

const MALFORMED = "json('bad')";

// Which fault comes first, and where none comes, since the value is not needed.
const faults = [
  `SELECT ${FAILING} + ${MALFORMED}`,
  `SELECT ${MALFORMED} + ${FAILING}`,
  `SELECT 0 AND ${FAILING}, ${FAILING} OR 1`,
  `SELECT (1 = 2) AND ${FAILING}`,
  `SELECT 1 WHERE (1 = 2) AND ${FAILING}`,
  `SELECT CASE WHEN (1 = 1) OR ${FAILING} THEN 1 END`,
  `SELECT (1, ${FAILING}) = (2, 1), (1, 2) < (2, ${FAILING})`,
  `SELECT (1, ${FAILING}) = (NULL, 1)`,
  `SELECT 2 BETWEEN 3 AND ${FAILING}`,
  `SELECT CASE WHEN 2 BETWEEN 3 AND ${FAILING} THEN 1 ELSE 2 END`,
  `SELECT ${MALFORMED} IN (1, 2, ${FAILING})`,
  `SELECT ${MALFORMED} IN (1, ${FAILING})`,
  `SELECT 1 IN (1, ${FAILING}), 1 IN (2, 1, id, ${FAILING}) FROM made`,
  `SELECT coalesce(id, ${FAILING}), iif(id, id, ${FAILING}), ifnull(NULL, id) FROM made`,
  `SELECT CASE WHEN id > 2 THEN ${FAILING} ELSE id END FROM made`,
  `SELECT id, failing FROM made`,
  'SELECT id FROM made WHERE failing',
  'SELECT 0 AND failing, coalesce(id, failing) FROM made',
  // Behind a COLLATE a call is computed before all else.
  ...[
    `${FAILING} + 1`,
    `(${FAILING} COLLATE rtrim) + 1`,
    `${FAILING} COLLATE rtrim`,
    `('a' COLLATE rtrim < 'b') + ${FAILING}`,
    `max(v, ${FAILING})`,
    `max(v, ${FAILING} COLLATE rtrim)`,
    `(1 BETWEEN 3 COLLATE rtrim AND ${FAILING})`,
    `(1 BETWEEN ${FAILING} AND 3 COLLATE rtrim)`,
  ].map((value) => `SELECT id FROM made WHERE id > 5 AND id < ${value}`),
  ...[
    `1 BETWEEN ${FAILING} COLLATE rtrim AND 3`,
    `1 NOT BETWEEN ${FAILING} COLLATE rtrim AND 3`,
    `1 IN (2, ${FAILING} COLLATE rtrim)`,
    `1 NOT IN (2, ${FAILING} COLLATE rtrim)`,
    `(${FAILING} COLLATE rtrim) IS NOT NULL`,
    `NOT ((${FAILING} COLLATE rtrim) IS NULL)`,
  ].map((value) => `SELECT ${value} WHERE 0`),
  // It is computed before the first row, but below an OR.
  `SELECT (+(${MALFORMED} COLLATE binary)) = a FROM empty`,
  `SELECT (-(${MALFORMED} COLLATE nocase)) OR a FROM empty`,
  `SELECT (-(${MALFORMED} COLLATE nocase)) OR (-(${FAILING} COLLATE nocase)) FROM made`,
  // A constant of a generated column stays one of it.
  'SELECT a FROM clocked',
  'SELECT b FROM clocked',
  'SELECT c FROM clocked',
];

const defaults = [
  ...["5", '-5', "'1e3'", "'x'", 'TRUE', '1e3', '0x10', "x'00ff'", '9223372036854775808', '(-(-0x10))', '(-0.0)'],
  ...["(-'12abc')", '(+CAST(1.5 AS INTEGER))', '(CAST(NULL AS TEXT))', '(-9999999999999999999)', "'é'"],
  ...['-0x8000000000000000', '-0x10000000000000000', '-9223372036854775808', '-9223372036854775809'],
];
const types = ['', 'INTEGER', 'REAL', 'TEXT', 'NUMERIC', 'BLOB'];

// Tables whose rows are older than some of their columns, and columns that are computed.
const tables = [
  'CREATE TABLE made(id INTEGER PRIMARY KEY, v)',
  "INSERT INTO made VALUES (1, 'a'), (2, NULL), (3, 2.5)",
  'ALTER TABLE made ADD COLUMN failing AS (abs(-9223372036854775807 - (id > 1)))',
  'CREATE TABLE old(a)',
  'INSERT INTO old VALUES (1)',
  ...defaults.flatMap((value, i) =>
    types.map((type, j) => encodeStatement(`ALTER TABLE old ADD COLUMN c${i}_${j} ${type} DEFAULT ${value}`))),
  `CREATE TABLE computed(a, b INT AS (a + 1), c TEXT AS (b || 'x') STORED, d REAL AS (b * 2), e AS (a IN (1, 2, NULL)),
    f AS (CASE a WHEN 1 THEN 'one' ELSE e END), g TEXT COLLATE NOCASE AS (a))`,
  "INSERT INTO computed(a) VALUES (1), (NULL), ('5'), (x'31'), (2.5), ('A')",
  'CREATE TABLE keyed(a, b REAL, c TEXT COLLATE NOCASE, d AS (c || a), PRIMARY KEY(c, a)) WITHOUT ROWID',
  "INSERT INTO keyed VALUES (1, 1, 'a'), (2, NULL, 'B'), (0, 2.5, 'A')",
  'CREATE TABLE strict(a ANY, b INT AS (a), c TEXT AS (a)) STRICT',
  "INSERT INTO strict(a) VALUES (1), ('2')",
  'CREATE TABLE empty(a)',
  // CREATE TABLE computes a constant of a generated column and fails with it, where ALTER TABLE takes the column.
  'CREATE TABLE clocked(a)',
  "INSERT INTO clocked VALUES ('x')",
  "ALTER TABLE clocked ADD COLUMN b AS (((date('now') COLLATE BINARY) || '') || a)",
  "ALTER TABLE clocked ADD COLUMN c AS (a || ((date('now') COLLATE nocase) || 'x'))",
];

const stored = [
  ...defaults.map((_, i) => `SELECT ${types.map((_type, j) => `c${i}_${j}`).join(', ')} FROM old`),
  'SELECT * FROM computed',
  "SELECT a FROM computed WHERE e OR g = 'a'",
  'SELECT d + b, c || f, g IN (1, 2, \'a\') FROM computed',
  'SELECT * FROM keyed',
  "SELECT d, b FROM keyed WHERE c = 'A' COLLATE BINARY",
  'SELECT * FROM strict',
  'SELECT v, json_array(v, json(\'[1]\'), +json(\'[2]\'), json(\'[3]\') || \'\') FROM made',
];

const nest = (count, before, behind) => `${before.repeat(count)}a${behind.repeat(count)}`;

const depths = [
  ['NOT ', ''],
  ['-(', ')'],
  ['((', ', 1) = (1, 1))'],
  ['CASE WHEN ', ' THEN 1 ELSE 0 END'],
  ['coalesce(NULL, ', ')'],
  ['iif(1, ', ', 2)'],
  ['(', ' IN (1, 2, 3))'],
].flatMap(([before, behind]) =>
  [800, 1100].map((count) => `SELECT ${nest(count, before, behind)} FROM one`));

// A planner asks at every level of a chain what of it is computed. These chains stay just below the limit of 1,000
// levels, and one stands several times in a statement, so that a search which starts over at each level gives no answer
// in time.
const besideConstants = [[' AND 1', 990], [' OR 0', 990], [' OR 0 AND 1', 495]].flatMap(([constants, count]) =>
{
  const condition = `a > 0${constants.repeat(count)}`;

  return [
    `SELECT ${Array(8).fill(condition).join(', ')} FROM one`,
    `SELECT a FROM one GROUP BY a HAVING ${condition} ORDER BY ${condition}`,
  ];
});

// The first count of a depth is one that SQLite takes, and the second one that it refuses, in any encoding alike.
export const plannerExpressionCases = [
  ...encodings.map((encoding) => ({
    name: `planner: expressions over pairs of values, ${encoding}`,
    run: (bench) => compareStatements(bench, pairs, { encoding: encoding, setup: buildPairs(encoding) }),
  })),
  ...createPlannerCases([
    { name: 'faults in expressions', setup: tables, statements: faults },
    { name: 'stored and generated columns', setup: tables, statements: stored },
  ]),
  ...Object.entries({ 'deep expressions': depths, 'long conditions with constants': besideConstants }).map(
    ([name, statements]) => ({
      name: `planner: ${name}, UTF-8`,
      run: (bench) =>
        compareStatements(bench, statements, { setup: ['CREATE TABLE one(a)', 'INSERT INTO one VALUES (1)'] }),
    })),
];
