import { askForValue } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { openSession, startDatabase } from '../../planner/sessions.mjs';
import { findDifferencesBehind } from '../../planner/shown-statements.mjs';
import { addAccesses, buildRunQuestion, encodeStatement, parseAccesses, statementToHex } from '../../syntax/questions.mjs';
import { createTopicCases } from '../../topics.mjs';

// What the authorizer of a connection hears of while statements run one behind the other, in the order of sqlite3: of
// each access once, whatever the engine reads for itself before, and of the statements that a virtual table runs. The
// cases of statements.mjs hold the accesses of one statement alone, but for many more of them. What a topic names as
// unasked sqlite3 alone hears, as the README of the package says.

// How SQLite loads the statistics that an ANALYZE wrote.
const loadedStatisticsPattern = /^READ 'sqlite_stat1' '(?:idx|stat)' /u;

// How SQLite fills the new database, behind the ATTACH of it.
const copiedByVacuumPattern = /^(?!ATTACH )/u;

const topics = [
  {
    name: 'rows and triggers',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b DEFAULT 7)',
      'CREATE TABLE log(a)',
      'CREATE INDEX i ON t(b)',
      'CREATE TRIGGER r AFTER INSERT ON t BEGIN INSERT INTO log VALUES (new.a); DELETE FROM log WHERE a = 7; END',
    ],
    statements: [
      'INSERT INTO t(b) VALUES (5), (6)',
      'INSERT INTO t(b) VALUES (5), (6)',
      'SELECT upper(b) FROM t WHERE a = 1',
      'SELECT count(*) FROM t',
      'UPDATE t SET b = b + 1 WHERE a = 2',
      'DELETE FROM t WHERE b = 5',
      'DELETE FROM log',
      'INSERT INTO log SELECT a FROM t',
      'REPLACE INTO t VALUES (1, 2) RETURNING b',
    ],
  },
  {
    name: 'transactions and settings',
    setup: ['CREATE TABLE t(a)'],
    statements: [
      'BEGIN',
      'SAVEPOINT s',
      'INSERT INTO t VALUES (1)',
      'ROLLBACK TO s',
      'RELEASE s',
      'COMMIT',
      'BEGIN IMMEDIATE',
      'ROLLBACK',
      'PRAGMA user_version = 5',
      'PRAGMA main.user_version',
      'PRAGMA table_info(t)',
      'PRAGMA foreign_keys = ON',
      'PRAGMA journal_mode',
      'PRAGMA no_such_pragma',
    ],
  },
  {
    name: 'changes of the schema',
    setup: ['CREATE TABLE t(a, b)', 'INSERT INTO t VALUES (1, 2)'],
    statements: [
      'CREATE TABLE u(a UNIQUE, b)',
      'CREATE INDEX i ON t(a) WHERE b > 0',
      'CREATE VIEW v AS SELECT a FROM t',
      'CREATE TRIGGER r AFTER DELETE ON t BEGIN SELECT 1; END',
      'REINDEX i',
      'REINDEX',
      'ALTER TABLE t RENAME TO w',
      'ALTER TABLE w RENAME COLUMN a TO c',
      'ALTER TABLE w ADD COLUMN d',
      'ALTER TABLE w DROP COLUMN d',
      'CREATE TEMP TABLE x(a)',
      'DROP TABLE x',
      'DROP TRIGGER r',
      'DROP VIEW v',
      'DROP INDEX i',
      'DROP TABLE u',
      'CREATE TABLE y AS SELECT * FROM w',
    ],
  },
  {
    name: 'a table of a module',
    setup: ['CREATE VIRTUAL TABLE box USING rtree(id, low, high)', 'CREATE TABLE t(a)'],
    statements: [
      'INSERT INTO box VALUES (1, 0, 5)',
      'CREATE VIRTUAL TABLE crate USING rtree(id, low, high)',
      'INSERT INTO crate VALUES (1, 0, 5), (2, 3, 4)',
      'ALTER TABLE crate RENAME TO barrel',
      'INSERT INTO barrel VALUES (3, 0, 5)',
      'DROP TABLE barrel',
      'INSERT INTO t VALUES (1)',
      'DROP TABLE box',
    ],
  },
  {
    name: 'a full-text index',
    setup: ['CREATE VIRTUAL TABLE papers USING fts5(title, body)', "INSERT INTO papers VALUES ('one', 'a word')"],
    statements: [
      "INSERT INTO papers VALUES ('two', 'another word')",
      'CREATE VIRTUAL TABLE letters USING fts5(body)',
      'ALTER TABLE letters RENAME TO notes',
      "INSERT INTO notes VALUES ('a word')",
      'DROP TABLE notes',
    ],
  },
  {
    name: 'other databases',
    setup: ['CREATE TABLE t(a)'],
    statements: [
      'CREATE TEMP TABLE x(a)',
      'CREATE TEMP TRIGGER r AFTER INSERT ON t BEGIN INSERT INTO x VALUES (new.a); END',
      'INSERT INTO t VALUES (1)',
      'SELECT * FROM x',
      'CREATE TEMP VIEW v AS SELECT a FROM main.t',
      'DROP VIEW v',
      'DROP TRIGGER r',
      'SELECT name FROM sqlite_schema',
      'SELECT * FROM missing',
    ],
  },
  {
    name: 'PRAGMA optimize',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE INDEX i ON t(a)',
      'CREATE TABLE u(a UNIQUE)',
      'INSERT INTO t VALUES (1, 2), (3, 4)',
      'INSERT INTO u VALUES (1)',
      'ANALYZE u',
    ],
    statements: [
      'PRAGMA optimize(3)',
      'PRAGMA optimize',
      'PRAGMA optimize',
      ...Array.from({ length: 5 }, () => 'INSERT INTO t SELECT a, b + 1 FROM t'),
      'PRAGMA optimize(0x10003)',
      'PRAGMA main.optimize(0x10002)',
    ],
    unasked: loadedStatisticsPattern,
  },
  {
    name: 'VACUUM',
    setup: ['CREATE TABLE t(a)', 'INSERT INTO t VALUES (1)'],
    statements: [
      'VACUUM',
      'VACUUM main',
      'VACUUM temp',
      "VACUUM INTO ''",
      "VACUUM INTO ':mem' || 'ory:'",
      'VACUUM INTO 5',
    ],
    unasked: copiedByVacuumPattern,
  },
];

// The second one is how FTS5 of SQLite sees that another connection wrote, which the one of the package asks its host.
const passedOver = new Set(['SELECT NULL NULL NULL NULL', "PRAGMA 'data_version' NULL 'main' NULL"]);
const ownTablePattern = /^[A-Z]+ '\w+_(?:node|rowid|parent|data|idx|content|docsize|config)' /u;

// The accesses in the order in which each is heard first, apart from those of the tables that a module keeps for itself.
// As the README of sqlite_schema has it, SQLite asks for a query inside a statement at another place, and as often as it
// goes over it.
const sortAccesses = (accesses, unasked) =>
{
  const heard = [...new Set(accesses)].filter((access) => !passedOver.has(access) && !unasked?.test(access));

  return {
    ofStatement: heard.filter((access) => !ownTablePattern.test(access)),
    ofModule: heard.filter((access) => ownTablePattern.test(access)),
  };
};

// The package can ask more for the tables that a module keeps for itself: SQLite prepares the statements over them once
// for a connection, and reads the node of an R*Tree without one.
const compareAccesses = async ({ sqlite, packageProgram }, { statement, unasked }) =>
{
  const { command, parseAnswer } = addAccesses(buildRunQuestion(encodeStatement(statement)));
  const sqliteAnswer = parseAnswer(`${await sqlite.ask(command)}\n`);
  const packageAnswer = await askForValue(packageProgram, `heard ${statementToHex(encodeStatement(statement))}`);
  const [accesses, , , stage] = packageAnswer.split(' ');
  const [heard, asked] = [
    sortAccesses(sqliteAnswer.accesses, unasked),
    sortAccesses(parseAccesses(accesses)),
  ];
  const [sqliteLines, packageLines] = [
    [...heard.ofStatement, ...heard.ofModule, sqliteAnswer.isTaken ? 'taken' : 'refused'],
    [
      ...asked.ofStatement,
      ...heard.ofModule.filter((access) => asked.ofModule.includes(access)),
      stage === undefined ? 'taken' : 'refused',
    ],
  ].map((lines) => lines.join('\n'));

  return sqliteLines === packageLines ? [] : [`sqlite3 hears\n${sqliteLines}\nthe package hears\n${packageLines}`];
};

const compareTopic = async (bench, { statements, setup, unasked }, { encoding }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { encoding: encoding, setup: setup });
  expectNoDifferences(
    await findDifferencesBehind(statements, (statement) =>
      compareAccesses(session, { statement: statement, unasked: unasked }),
    ),
  );
};

export const connectionAuthorizerCases = createTopicCases({
  subject: 'the authorizer of a connection',
  firstSeed: 0,
  topics: topics,
  check: compareTopic,
});
