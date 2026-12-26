import { createPlannerCases } from '../../planner/sessions.mjs';

// SQLite exchanges the sides of a comparison whose right side alone a search could find, and does so in the tree of the
// statement. So whoever reads the condition later, such as for the filter of a partial index or for an expression that
// an index holds, finds it the other way round. exprCommute in whereexpr.c.

const rows = 'INSERT INTO t VALUES (5, 0, 9), (0, 1, 3), (5, 1, 4), (2, 2, 2), (1, 5, 7)';
const table = 'CREATE TABLE t(a, b, c)';
const collatedTable = 'CREATE TABLE t(a, b COLLATE nocase, c)';
const otherRows = ['CREATE TABLE u(x, y)', 'INSERT INTO u VALUES (1, 5), (0, 5), (3, 1)'];

const topics = [
  {
    name: 'exchanged sides below an OR and the filter of a partial index',
    setup: [table, 'CREATE INDEX i ON t(c) WHERE a = 5 OR b = 1', rows],
    statements: [
      'SELECT c FROM t INDEXED BY i WHERE 5 = a OR b = 1',
      ...['5 = a OR b = 1', '5 = a OR 1 = b', 'a = 5 OR 1 = b', 'likely(5 = a) OR 1 = b', '(0 OR 5 = a) OR 1 = b']
        .map((condition) => `SELECT c FROM t WHERE ${condition}`),
    ],
  },
  {
    name: 'exchanged sides in an AND below an OR and the filter of a partial index',
    setup: [table, 'CREATE INDEX i ON t(c) WHERE a = 5 OR (b = 1 AND a > 3)', rows],
    statements: ['5 = a OR (1 = b AND 3 < a)', 'a = 5 OR (b = 1 AND 3 < a)', 'a = 5 OR (b = 1 AND (3 < a OR 0))']
      .map((condition) => `SELECT c FROM t WHERE ${condition}`),
  },
  {
    name: 'exchanged sides and the filter of a covering index',
    setup: [table, 'CREATE INDEX i ON t(b) WHERE a = 5', rows],
    statements: ['5 = a', 'a = 5', '5 = a AND 1 = b'].map((condition) => `SELECT b FROM t WHERE ${condition}`),
  },
  {
    name: 'exchanged sides and a comparison in an index',
    setup: [table, 'CREATE INDEX i ON t(b, (a = 5))', rows, ...otherRows],
    statements: [
      ...['5 = a', 'a = 5', '5 = a AND b > 0', '5 = a OR b = 1', '0 OR 5 = a', '(c AND 0) OR 5 = a']
        .map((condition) => `SELECT b FROM t WHERE ${condition}`),
      'SELECT b, 5 = a FROM t WHERE 5 = a',
      'SELECT b, x FROM t JOIN u ON 5 = a',
      'SELECT x, b FROM u LEFT JOIN t ON 5 = a',
      'SELECT x, b FROM u LEFT JOIN t ON 5 = a AND b = x',
      'SELECT x, b FROM u LEFT JOIN t ON b = x WHERE 5 = a OR b IS NULL',
    ],
  },
  {
    name: 'exchanged sides and the same comparison in an index',
    setup: [table, 'CREATE INDEX i ON t(b, (5 = a))', rows],
    statements: ['5 = a', 'a = 5', '5 = a OR b = 1'].map((condition) => `SELECT b FROM t WHERE ${condition}`),
  },
  {
    name: 'exchanged sides and a whole condition in an index',
    setup: [table, 'CREATE INDEX i ON t(b, (a = 5 AND c > 3), (a = 5 OR (c > 3 AND b < 4)))', rows],
    statements: [
      '5 = a AND 3 < c', '5 = a AND c > 3', 'likely(5 = a) AND c > 3', '5 = a OR (3 < c AND 4 > b)',
      'a = 5 OR (3 < c AND b < 4)', 'c + 1 OR (3 < c AND b < 4)',
    ].map((condition) => `SELECT b FROM t WHERE ${condition}`),
  },
  {
    name: 'exchanged sides of an OR that is searched',
    setup: [table, 'CREATE INDEX i ON t(a)', 'CREATE INDEX j ON t(c)', 'CREATE INDEX k ON t(b) WHERE a = 5', rows],
    statements: [
      '5 = a OR 3 = c', '(5 = a OR 3 = c) AND 1 = b', '(5 = a AND 1 = b) OR 3 = c', '5 = a OR 3 = a',
      '5 < a OR a = 5', '5 > a OR (5 = a AND b = 1)',
    ].map((condition) => `SELECT * FROM t WHERE ${condition}`),
  },
  // Rows are another comparison for SQLite once they stand the other way round, and so are values that would compare by
  // another collation then.
  {
    name: 'exchanged rows and the filter of a partial index',
    setup: [table, 'CREATE INDEX i ON t(c) WHERE (a, b) > (1, 2)', rows],
    statements: [
      'SELECT c FROM t WHERE (1, 2) < (a, b)',
      'SELECT c FROM t WHERE (a, b) > (1, 2)',
      'SELECT c FROM t INDEXED BY i WHERE (1, 2) < (a, b)',
    ],
  },
  {
    name: 'exchanged rows in an index',
    setup: [table, 'CREATE INDEX i ON t(c, ((1, 2) < (a, b)))', 'CREATE INDEX j ON t(b, ((a, b) > (1, 2)))', rows],
    statements: ['b', 'c'].flatMap((column) => [
      `SELECT ${column} FROM t WHERE (1, 2) < (a, b)`,
      `SELECT ${column} FROM t WHERE (a, b) > (1, 2)`,
    ]),
  },
  {
    name: 'exchanged sides of two collations and the filter of a partial index',
    setup: [collatedTable, 'CREATE INDEX i ON t(c) WHERE a = +b', rows],
    statements: [
      'SELECT c FROM t WHERE +b = a',
      'SELECT c FROM t WHERE a = +b',
      'SELECT c FROM t INDEXED BY i WHERE +b = a',
    ],
  },
  {
    name: 'exchanged sides of two collations below an OR',
    setup: [collatedTable, 'CREATE INDEX i ON t(c) WHERE a = +b OR c = 3', rows],
    statements: ['+b = a OR c = 3', 'a = +b OR 3 = c'].map((condition) => `SELECT c FROM t WHERE ${condition}`),
  },
  // The column is NOT NULL, so that the test is false once the LEFT JOIN is an inner one.
  {
    name: 'exchanged sides beside a test for NULL that no row passes',
    setup: ['CREATE TABLE t(a NOT NULL, b, c)', 'CREATE INDEX i ON t(b, (a IS NULL))', rows, ...otherRows],
    statements: [
      'a IS NULL', '(a IS NULL OR 1 = b)', '(1 = b OR (a IS NULL AND 2 < x))',
      '(x = 1 OR (0 OR (2 = b AND a IS NULL)))',
    ].map((condition) => `SELECT x, b FROM u LEFT JOIN t ON b = x WHERE b > 0 AND ${condition}`),
  },
];

export const plannerExchangedSidesCases = createPlannerCases(91000, topics);
