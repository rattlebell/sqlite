import { createStatementCases } from '../../planner/sessions.mjs';

// What a session does with a table of polygons in the forms that the random statements leave out: columns with every
// kind of constraint, rows without the names of their columns, values that are no polygon, and rowids that are taken.

const NAMES = 'SELECT type, name, tbl_name, sql FROM sqlite_schema';
const SQUARE = "'[[0,0],[2,0],[2,2],[0,2],[0,0]]'";
const TRIANGLE = "'[[1,1],[5,1],[1,5],[1,1]]'";
// The triangle of 0,0 1,0 and 0,1 with the highest byte of each number first.
const BLOB = "x'0000000300000000000000003f80000000000000000000003f800000'";
const FAR = "'[[90,90],[91,90],[91,91],[90,90]]'";

const buildColumns = (count) => Array.from({ length: count }, (_, i) => `c${i}`).join(', ');

const topics = [
  {
    name: 'columns beside a polygon',
    statements: [
      'CREATE VIRTUAL TABLE plain USING geopoly',
      `INSERT INTO plain VALUES (${SQUARE})`,
      'SELECT * FROM plain',
      `CREATE VIRTUAL TABLE g USING geopoly(a INT PRIMARY KEY, b TEXT NOT NULL DEFAULT 'x', c UNIQUE, check(a > 1))`,
      `INSERT INTO g VALUES (${SQUARE}, 0, NULL, 1), (${SQUARE}, 0, NULL, 1)`,
      'SELECT * FROM g',
      'SELECT * FROM g_rowid',
      `INSERT INTO g(_shape) VALUES (${SQUARE})`,
      'SELECT rowid, a, b, c FROM g',
      `CREATE VIRTUAL TABLE wide USING geopoly(${buildColumns(100)})`,
      `INSERT INTO wide(_shape, c99, c0) VALUES (${TRIANGLE}, 'last', 'first')`,
      'SELECT rowid, c0, c1, c99 FROM wide',
      `CREATE VIRTUAL TABLE wider USING geopoly(${buildColumns(101)})`,
      'CREATE VIRTUAL TABLE bad USING geopoly(_shape)',
      'CREATE VIRTUAL TABLE bad USING geopoly(a, A)',
      'CREATE VIRTUAL TABLE bad USING geopoly(a COLLATE nothing)',
      'CREATE VIRTUAL TABLE bad USING geopoly(a, b AS (a))',
      'CREATE VIRTUAL TABLE bad USING geopoly(a PRIMARY KEY, b PRIMARY KEY)',
      'CREATE VIRTUAL TABLE bad USING geopoly(a TEXT PRIMARY KEY AUTOINCREMENT)',
      'CREATE VIRTUAL TABLE bad USING geopoly(+a)',
      'CREATE VIRTUAL TABLE bad USING geopoly(a, , b)',
      NAMES,
    ],
    setup: [],
  },
  {
    name: 'what is no polygon',
    statements: [
      `INSERT INTO g VALUES (${BLOB}, 'blob')`,
      ...['NULL', '5', "'junk'", "''", "x'0100'", "'[[0,0],[1,1],[0,0]]'", "'[[0,0],[1,0],[1,1],[0,1]]'"].map((value) =>
        `INSERT INTO g VALUES (${value}, 'refused')`),
      ...['ABORT', 'FAIL', 'IGNORE', 'REPLACE'].map((clause) =>
        `INSERT OR ${clause} INTO g VALUES (${FAR}, '${clause}'), ('junk', 'refused'), (${FAR}, 'behind')`),
      'SELECT rowid, * FROM g',
      "INSERT INTO g(name) VALUES ('no shape')",
      "UPDATE g SET _shape = 'junk'",
      "UPDATE OR IGNORE g SET _shape = NULL, name = 'other' WHERE rowid = 1",
      `UPDATE g SET _shape = ${TRIANGLE} WHERE rowid = 1`,
      'SELECT rowid, * FROM g',
      ...['NULL', "'junk'", '5'].flatMap((value) => [
        `SELECT rowid FROM g WHERE geopoly_overlap(_shape, ${value})`,
        `SELECT rowid FROM g WHERE geopoly_within(_shape, ${value})`,
        `SELECT rowid FROM g WHERE geopoly_within(${value}, _shape)`,
      ]),
      'BEGIN',
      `INSERT INTO g VALUES (${FAR}, 'kept')`,
      `INSERT INTO g VALUES (${FAR}, 'undone'), ('junk', 'refused')`,
      `INSERT OR ROLLBACK INTO g VALUES (${FAR}, 'undone'), ('junk', 'refused')`,
      'SELECT rowid, name FROM g; SELECT * FROM g_node; SELECT * FROM g_rowid',
      'COMMIT',
      'SELECT rowid, name FROM g',
    ],
    setup: ['CREATE VIRTUAL TABLE g USING geopoly(name)', `INSERT INTO g VALUES (${SQUARE}, 'square')`],
  },
  {
    name: 'rows of polygons by their rowids',
    statements: [
      `INSERT INTO g(rowid, _shape, label) VALUES (1, ${FAR}, 'taken')`,
      `INSERT OR IGNORE INTO g(rowid, _shape, label) VALUES (1, ${FAR}, 'taken'), (7, ${FAR}, 'new')`,
      `INSERT OR REPLACE INTO g(rowid, _shape, label) VALUES (1, ${FAR}, 'replaced')`,
      `INSERT INTO g(rowid, _shape, label) VALUES ('x', ${FAR}, 'no rowid')`,
      'SELECT * FROM g; SELECT * FROM g_rowid',
      // The columns that no text names stay as they are, the polygon too.
      "UPDATE g SET label = 'Other', hidden = 5 WHERE rowid = 2",
      'UPDATE g SET rowid = 20 WHERE rowid = 2',
      'UPDATE g SET rowid = 7 WHERE rowid = 20',
      'UPDATE OR REPLACE g SET rowid = 7 WHERE rowid = 20',
      `UPDATE g SET rowid = 30, _shape = ${SQUARE} WHERE rowid = 7`,
      'UPDATE g SET rowid = NULL WHERE rowid = 30',
      'SELECT rowid, *, hidden FROM g; SELECT * FROM g_rowid; SELECT * FROM g_node',
      "SELECT rowid FROM g WHERE label = 'OTHER'",
      "SELECT rowid FROM g WHERE rowid = '1'",
      `SELECT rowid FROM g WHERE geopoly_overlap(_shape, ${SQUARE}) AND rowid = 1`,
      `SELECT rowid FROM g WHERE geopoly_overlap(_shape, ${SQUARE}) AND geopoly_within(_shape, ${SQUARE})`,
      `SELECT rowid FROM g WHERE geopoly_within(${SQUARE}, _shape)`,
      `DELETE FROM g WHERE geopoly_within(_shape, ${SQUARE})`,
      'SELECT rowid, hidden FROM g',
      'ALTER TABLE g RENAME TO [other g]',
      `INSERT INTO [other g] VALUES (${TRIANGLE}, 'behind the rename')`,
      `SELECT * FROM [other g] WHERE geopoly_overlap(_shape, ${SQUARE})`,
      NAMES,
      "SELECT rtreecheck('other g')",
      'DROP TABLE [other g]',
      NAMES,
    ],
    setup: [
      'CREATE VIRTUAL TABLE g USING geopoly(label TEXT COLLATE nocase, hidden INT HIDDEN)',
      `INSERT INTO g VALUES (${SQUARE}, 'square'), (${TRIANGLE}, 'triangle'), (${BLOB}, 'blob')`,
    ],
  },
];

export const polygonStatementCases = createStatementCases('rtree', topics);
