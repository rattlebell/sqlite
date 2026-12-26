import { createStatementCases, withoutPlans } from '../../planner/sessions.mjs';
import { beforeRunning, withExtendedCode } from '../../rtree/failures.mjs';

// What a session does with R-trees beside filling and asking them: their names in every database, transactions, changes
// beyond those of the random sessions, writes to shadow tables, shadow tables that are missing or of another form, and
// the functions that look at a tree.

const NAMES = 'SELECT type, name, tbl_name, sql FROM sqlite_schema';
const TREE_ROWS = 'SELECT * FROM r; SELECT * FROM r_node; SELECT * FROM r_parent; SELECT * FROM r_rowid';

const buildBoxes = (count) =>
{
  return Array.from({ length: count }, (_, i) => `(${i + 1}, ${i}, ${i + 2}, 'row ${i}')`).join(', ');
};

// Tables of one name each, of which the setup damages something.
const damages = [
  ['no_node', 'DROP TABLE no_node_node'],
  ['no_rowid', 'DROP TABLE no_rowid_rowid'],
  ['no_parent', 'DROP TABLE no_parent_parent'],
  ['no_root', 'DELETE FROM no_root_node'],
  ['small_root', "UPDATE small_root_node SET data = x'00000000'"],
  ['null_root', 'UPDATE null_root_node SET data = NULL'],
  ['other_node', 'DROP TABLE other_node_node; CREATE TABLE other_node_node(nodeno INTEGER PRIMARY KEY, bytes)'],
  ['other_rowid', 'DROP TABLE other_rowid_rowid; CREATE TABLE other_rowid_rowid(rowid INTEGER PRIMARY KEY, node)'],
  ['deep_root', "UPDATE deep_root_node SET data = CAST(x'ffff' || substr(data, 3) AS BLOB)"],
  ['many_cells', "UPDATE many_cells_node SET data = CAST(x'0000ffff' || substr(data, 5) AS BLOB)"],
];

const topics = [
  {
    name: 'names in every database',
    statements: [
      `CREATE VIRTUAL TABLE "it's a ""tree""" USING rtree(id, "a 1", [b 1], +"the 'rest'")`,
      `INSERT INTO "it's a ""tree""" VALUES ${buildBoxes(60)}`,
      `SELECT * FROM "it's a ""tree""" WHERE "a 1" > 57`,
      NAMES,
      `SELECT rtreecheck('it''s a "tree"')`,
      `ALTER TABLE "it's a ""tree""" RENAME TO [an % other]`,
      'SELECT * FROM "an % other" WHERE id = 3',
      `SELECT * FROM "it's a ""tree"""`,
      NAMES,
      `ATTACH ':memory:' AS "o""ther"`,
      'CREATE VIRTUAL TABLE "o""ther".r USING rtree_i32(id, a, b)',
      'CREATE VIRTUAL TABLE temp.r USING rtree(id, a, b, c, d)',
      'CREATE VIRTUAL TABLE main.r USING rtree(id, a, b)',
      'INSERT INTO "o""ther".r VALUES (1, 1.5, 2.5)',
      'INSERT INTO r VALUES (2, 1.5, 2.5, 3.5, 4.5)',
      'INSERT INTO main.r VALUES (3, 1.5, 2.5)',
      'SELECT * FROM r; SELECT * FROM main.r; SELECT * FROM "o""ther".r',
      "SELECT rtreecheck('r'), rtreecheck('temp', 'r')",
      'ALTER TABLE "o""ther".r RENAME TO s',
      'SELECT * FROM s WHERE a <= 1',
      'SELECT name FROM "o""ther".sqlite_schema; SELECT name FROM temp.sqlite_schema',
      'DROP TABLE r',
      'SELECT * FROM r',
      'DROP TABLE s',
      'DETACH "o""ther"',
      'DROP TABLE r; DROP TABLE [AN % OTHER]',
      NAMES,
    ],
    setup: [],
  },
  {
    name: 'names that are taken',
    statements: [
      'CREATE VIRTUAL TABLE a USING rtree(id, x, y)',
      'CREATE VIRTUAL TABLE b USING rtree(id, x, y)',
      'CREATE VIRTUAL TABLE IF NOT EXISTS a USING rtree(id, x, y)',
      'CREATE VIRTUAL TABLE a USING rtree(id, x, y)',
      'CREATE TABLE c_parent(kept)',
      'CREATE VIRTUAL TABLE c USING rtree(id, x, y)',
      NAMES,
      { sql: 'ALTER TABLE a RENAME TO c', adaptFailure: beforeRunning },
      NAMES,
      'SELECT * FROM a; SELECT * FROM b',
      'ALTER TABLE a RENAME TO b',
      'ALTER TABLE a RENAME TO A',
      NAMES,
      'INSERT INTO a VALUES (1, 2, 3)',
      'SELECT * FROM a',
    ],
    setup: [],
  },
  {
    name: 'transactions and savepoints',
    statements: [
      'BEGIN',
      'INSERT INTO r VALUES (1000, 1, 2, 3)',
      'SAVEPOINT s',
      'DELETE FROM r WHERE a < 90',
      'SELECT id, d FROM r',
      'ROLLBACK TO s',
      'SELECT * FROM r_rowid; SELECT * FROM r WHERE a > 95',
      // A row that is refused behind others that are not.
      'INSERT INTO r VALUES (1001, 1, 2, 3), (1002, 2, 1, 3)',
      'INSERT OR FAIL INTO r VALUES (1003, 1, 2, 3), (1002, 2, 1, 3)',
      'INSERT INTO r VALUES (1000, 1, 2, 3)',
      'UPDATE r SET a = 9 WHERE id = 1000',
      'SELECT * FROM r WHERE id >= 1000',
      'INSERT OR ROLLBACK INTO r VALUES (1000, 1, 2, 3)',
      'SELECT * FROM r WHERE id >= 1000',
      'BEGIN; DROP TABLE r',
      'SELECT * FROM r',
      'ROLLBACK',
      'SELECT * FROM r WHERE id < 5',
      'BEGIN; ALTER TABLE r RENAME TO q; INSERT INTO q VALUES (2000, 1, 2, 3)',
      'SELECT * FROM q WHERE id >= 1000',
      'ROLLBACK',
      'SELECT * FROM q',
      'SELECT * FROM r WHERE id >= 1000',
      'BEGIN; CREATE VIRTUAL TABLE q USING rtree(id, a, b); INSERT INTO q VALUES (1, 2, 3)',
      'SAVEPOINT t; CREATE VIRTUAL TABLE p USING rtree(id, a, b); INSERT INTO p VALUES (1, 2, 3)',
      'ROLLBACK TO t',
      'SELECT * FROM p',
      'SELECT * FROM q',
      'COMMIT',
      'SELECT * FROM q; SELECT * FROM r_node; SELECT * FROM r_rowid; SELECT * FROM r_parent',
    ],
    setup: ['CREATE VIRTUAL TABLE r USING rtree(id, a, b, +d)', `INSERT INTO r VALUES ${buildBoxes(100)}`],
  },
  {
    name: 'changes by the columns of a row, by joins, and by triggers',
    statements: [
      ...['UPDATE r SET a = a - 1, b = b + 1, d = a', 'UPDATE r SET id = id + 200 WHERE a > 90 AND b < 97'],
      ...['UPDATE r SET a = b, b = a WHERE id = 5', 'UPDATE r SET a = b, b = a WHERE a <> b', TREE_ROWS],
      ...['', 'OR IGNORE', 'OR REPLACE'].flatMap((clause) => [
        ...[`UPDATE ${clause} r SET id = 7 WHERE id = 6`, `UPDATE ${clause} r SET id = 8 WHERE id IN (9, 10)`, TREE_ROWS],
      ]),
      ...["UPDATE r SET id = 'x' WHERE id = 1", 'UPDATE r SET id = NULL WHERE id = 1', 'UPDATE r SET id = 1.5 WHERE id = 2'],
      ...['UPDATE r SET d = 1 RETURNING id', 'DELETE FROM r WHERE id = 1 RETURNING id'],
      // Two entries of s for one row, and one for none.
      'UPDATE r SET a = a - w, d = s.k FROM s WHERE of = r.id',
      ...['UPDATE r SET id = r.id + 500, b = max(b, w) FROM s WHERE of = r.id AND w > 1', TREE_ROWS],
      ...['UPDATE s SET w = r.a FROM r WHERE r.id = of AND r.a > 10', 'SELECT * FROM s'],
      // Triggers of a stored table keep the tree in step with it.
      ...['INSERT INTO p VALUES (1, 5, 6), (2, 7, 8), (3, 9, 10)', 'UPDATE p SET low = low - 1 WHERE id > 1'],
      ...['UPDATE p SET id = id + 10, high = high + 1', 'UPDATE OR IGNORE p SET low = 100 WHERE id = 11'],
      ...['DELETE FROM p WHERE id = 12', 'SELECT * FROM p', 'SELECT * FROM of_p; SELECT * FROM of_p_node'],
      ...['DELETE FROM r WHERE a > 20 AND a < 60', 'DELETE FROM r WHERE id IN (3, 1, 3)', 'DELETE FROM r WHERE id = 2'],
      ...[TREE_ROWS, "SELECT rtreecheck('r'), rtreecheck('of_p')", 'DELETE FROM r', TREE_ROWS],
    ],
    setup: [
      ...['CREATE VIRTUAL TABLE r USING rtree(id, a, b, +d)', `INSERT INTO r VALUES ${buildBoxes(100)}`],
      ...['CREATE TABLE s(k, of, w)', "INSERT INTO s VALUES ('x', 20, 1), ('y', 21, 2), ('z', 20, 3), ('none', 999, 4)"],
      ...['CREATE TABLE p(id INTEGER PRIMARY KEY, low, high)', 'CREATE VIRTUAL TABLE of_p USING rtree(id, low, high)'],
      'CREATE TRIGGER p_new AFTER INSERT ON p BEGIN INSERT INTO of_p VALUES (new.id, new.low, new.high); END',
      `CREATE TRIGGER p_changed AFTER UPDATE ON p BEGIN
        UPDATE of_p SET id = new.id, low = new.low, high = new.high WHERE id = old.id; END`,
      'CREATE TRIGGER p_gone AFTER DELETE ON p BEGIN DELETE FROM of_p WHERE id = old.id; END',
    ],
  },
  {
    // Nobody but the module writes to these, while the connection is a defensive one.
    name: 'shadow tables that somebody writes to',
    statements: [
      'INSERT INTO r_node VALUES (7, 7)',
      "UPDATE r_node SET data = x''",
      'DELETE FROM R_ROWID',
      'DROP TABLE r_parent',
      'ALTER TABLE r_parent RENAME TO other',
      'ALTER TABLE r_node ADD COLUMN more',
      'ALTER TABLE r_node DROP COLUMN data',
      'ALTER TABLE r_node RENAME COLUMN data TO bytes',
      'CREATE INDEX i ON r_rowid(nodeno)',
      'CREATE TRIGGER t AFTER INSERT ON r_node BEGIN SELECT 1; END',
      'CREATE TRIGGER t AFTER INSERT ON p BEGIN DELETE FROM r_node; END',
      'INSERT INTO p VALUES (1)',
      'CREATE VIEW v AS SELECT nodeno, length(data) FROM r_node',
      'CREATE TABLE q_node(a)',
      'CREATE VIRTUAL TABLE q USING rtree(id, a, b)',
      'DROP TABLE r',
      'CREATE TABLE r_node(a)',
      'CREATE TABLE r_parent(a); INSERT INTO r_parent VALUES (1); DROP TABLE r_parent',
      NAMES,
    ],
    setup: ['CREATE VIRTUAL TABLE r USING rtree(id, a, b)', 'CREATE TABLE p(a)'],
  },
  {
    name: 'shadow tables that are missing or of another form',
    options: { writesShadowTables: true },
    statements: [
      ...damages.flatMap(([table]) => [
        `SELECT * FROM ${table}`,
        `INSERT INTO ${table} VALUES (1, 2, 3)`,
        { sql: `SELECT rtreecheck('${table}')`, adaptFailure: withExtendedCode },
        `ALTER TABLE ${table} RENAME TO moved_${table}`,
        `DROP TABLE moved_${table}`,
        `DROP TABLE ${table}`,
      ]),
      NAMES,
    ],
    setup: damages.flatMap(([table, damage]) => [
      `CREATE VIRTUAL TABLE ${table} USING rtree(id, a, b)`,
      `INSERT INTO ${table} VALUES (1, 2, 3)`,
      damage,
    ]),
  },
  {
    name: 'functions over the nodes',
    statements: withoutPlans([
      'SELECT nodeno, rtreedepth(data), rtreenode(1, data) FROM r_node',
      'SELECT nodeno, rtreenode(2, data) FROM r_node',
      'SELECT rtreenode(5, data), rtreenode(6, data), rtreenode(0, data), rtreenode(NULL, data) FROM r_node',
      "SELECT rtreenode(1, x'00000001'), rtreenode(1, '0000'), rtreenode(1, NULL), rtreenode('1', zeroblob(9))",
      'SELECT rtreenode(1)',
      "SELECT rtreedepth('0001')",
      'SELECT rtreedepth(NULL)',
      "SELECT rtreedepth(x'0102'), rtreedepth(x'010203')",
      'SELECT rtreedepth()',
      "SELECT rtreecheck('r'), rtreecheck('main', 'r'), rtreecheck('MAIN', 'R')",
      'SELECT rtreecheck()',
      "SELECT rtreecheck('main', 'r', 1)",
      "SELECT rtreecheck('nothing', 'r')",
      "SELECT rtreecheck('nothing')",
      'SELECT rtreecheck(NULL)',
      "SELECT rtreecheck('p')",
    ]),
    setup: [
      'CREATE VIRTUAL TABLE r USING rtree(id, a, b, +c)',
      `INSERT INTO r VALUES ${buildBoxes(120)}`,
      'CREATE TABLE p(a, b, c)',
    ],
  },
];

export const rtreeStatementCases = createStatementCases('rtree', topics);
