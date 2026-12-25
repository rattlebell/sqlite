import { createPlannerCases } from '../../planner/sessions.mjs';

// Searches in an index behind a first column that no condition speaks of: once for each value of that column, where the
// statistics say that they are few.

const rows = Array.from({ length: 400 }, (_, i) =>
  `(${i}, ${[1, 2, 'NULL', "'x'"][i % 4]}, ${i % 3}, ${i % 7 === 0 ? 'NULL' : i % 50}, ${i % 5})`);

const queries = [
  'SELECT a, b, c FROM t WHERE c = 7',
  'SELECT a FROM t WHERE c = 7 ORDER BY a',
  'SELECT a, b FROM t WHERE c = 7 ORDER BY b, d',
  'SELECT a, b FROM t WHERE c = 7 ORDER BY b DESC, d DESC',
  'SELECT a, b FROM t WHERE c = 7 ORDER BY d',
  'SELECT a FROM t WHERE c IS 7',
  'SELECT a FROM t WHERE c IS NULL',
  'SELECT a FROM t WHERE c IS NOT NULL AND d = 1',
  'SELECT a FROM t WHERE c = NULL',
  'SELECT a FROM t WHERE c IN (7, 8, NULL)',
  'SELECT a FROM t WHERE c IN (7, 8) ORDER BY b, d, c',
  'SELECT a FROM t WHERE c > 45',
  'SELECT a FROM t WHERE c > 3 AND c <= 5',
  'SELECT a FROM t WHERE c < 3 ORDER BY b DESC',
  'SELECT a FROM t WHERE c = 7 AND e = 2',
  'SELECT a FROM t WHERE c = 7 AND e > 2',
  'SELECT a FROM t WHERE e = 2',
  'SELECT a FROM t WHERE e = 2 AND d = 1',
  'SELECT a FROM t WHERE b = 1 AND c = 7',
  'SELECT a FROM t WHERE c = 7 AND b IS NOT NULL',
  "SELECT a FROM t WHERE c = '7'",
  'SELECT a FROM t WHERE c = 7 LIMIT 2',
  'SELECT a FROM t WHERE c = 7 ORDER BY b NULLS LAST, d',
  'SELECT s.a, t.a FROM t AS s JOIN t ON t.c = s.c WHERE s.a < 9',
  'SELECT s.a, t.a FROM t AS s LEFT JOIN t ON t.c = s.a + 40 AND t.e = 1 WHERE s.a < 12',
  'SELECT a FROM u WHERE c = 7',
  'SELECT a FROM u WHERE c > 45 ORDER BY b',
  'SELECT c FROM k WHERE c = 7',
  'SELECT * FROM k WHERE c = 7 AND d = 1',
  'SELECT * FROM k WHERE c < 2 ORDER BY b DESC, d DESC',
  'SELECT a FROM empty WHERE c = 7',
  'SELECT a FROM t WHERE c = abs(-9223372036854775808)',
  'SELECT a FROM empty WHERE c = abs(-9223372036854775808)',
  'UPDATE t SET e = e + 1 WHERE c = 7',
  'UPDATE t SET b = 1 WHERE c = 8',
  'DELETE FROM t WHERE c = 9',
  'SELECT * FROM t WHERE c BETWEEN 7 AND 9',
];

const statistics = [
  {
    name: 'few values in the first column',
    counts: { tbdce: '10000 5000 2000 10 2', ubc: '10000 100 1', key: '10000 2000 500 1' },
  },
  {
    name: 'few values that are counted wrong',
    counts: { tbdce: '100 5000 20 30 2', ubc: '10000 17 17', key: '10 2 18 1' },
  },
  {
    name: 'few values in an index without order',
    counts: { tbdce: '10000 5000 2000 10 2 unordered', ubc: '10000 100 1' },
  },
  {
    name: 'few values and noskipscan',
    counts: { tbdce: '10000 5000 2000 10 2 noskipscan', ubc: '10000 100 1 sz=9 noskipscan' },
  },
];

const buildSetup = ({ tbdce, ubc, key = '10000 18 18 1' }) => [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, d, c, e)',
  'CREATE INDEX tbdce ON t(b, d DESC, c, e)',
  `INSERT INTO t VALUES ${rows.join(', ')}`,
  'CREATE TABLE u(a INTEGER PRIMARY KEY, b, c NOT NULL)',
  'CREATE UNIQUE INDEX ubc ON u(b DESC, c)',
  'INSERT INTO u SELECT a, a / 50, a % 50 FROM t',
  'CREATE TABLE k(b, d, c, v, PRIMARY KEY (b, d, c)) WITHOUT ROWID',
  'INSERT OR IGNORE INTO k SELECT a % 3, d, a % 50, a FROM t',
  'CREATE TABLE empty(a INTEGER PRIMARY KEY, b, c)',
  'CREATE INDEX ebc ON empty(b, c)',
  'ANALYZE',
  'DELETE FROM sqlite_stat1',
  `INSERT INTO sqlite_stat1 VALUES ('t', 'tbdce', '${tbdce}'), ('u', 'ubc', '${ubc}'), ('k', 'k', '${key}'),
    ('empty', 'ebc', '10000 5000 2')`,
];

const topics = statistics.map(({ name, counts }) => ({
  name: `a search for each of ${name}`,
  statements: queries,
  buildSetup: () => buildSetup(counts),
}));

export const plannerSkipScanCases = createPlannerCases(88000, topics);
