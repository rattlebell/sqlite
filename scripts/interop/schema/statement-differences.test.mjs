import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { judgeStatementAnswers } from './statement-differences.mjs';

const query = 'SELECT NULL NULL NULL NULL';
const unreadU = "READ 'u' '' 'main' NULL";
const columnOfU = "READ 'u' 'x' 'main' NULL";
const callOfAbs = "FUNCTION NULL 'abs' NULL NULL";

const take = (...accesses) =>
{
  return { isTaken: true, accesses: accesses };
};

const refuse = (message, place = '') =>
{
  return { isTaken: false, message: message, place: place };
};

const judge = ({ statement, schemaText = 'CREATE TABLE u(x)' }, sqliteAnswer, packageAnswer) =>
{
  return judgeStatementAnswers([], { schemaText: schemaText, statement: statement }, sqliteAnswer, packageAnswer);
};

// Statements of which the package alone asks for access: those that excuse it, and near ones that do not.
const passedOver = [
  {
    rule: 'a query in an OR that a number settles',
    access: query,
    covered: [
      'EXPLAIN DELETE FROM t WHERE 1 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE b = (SELECT x FROM u) /* 0 */ OR ((1))',
      'DELETE FROM t WHERE b = (SELECT x FROM u) OR a OR 2147483647 OR c',
      'DELETE FROM t WHERE (a OR 0x1) OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE true OR b = (SELECT x FROM u)',
      'UPDATE t SET b = 1 OR (SELECT x FROM u)',
      'DELETE FROM t WHERE 1 OR (VALUES (1), (2))',
    ],
    near: [
      'DELETE FROM t WHERE 0 OR (VALUES (1), (2))',
      'DELETE FROM t WHERE a = 5 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE b = (SELECT x FROM u) OR 5 = a',
      'DELETE FROM t WHERE 0 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE -1 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE NOT 1 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE 1.5 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE 2147483648 OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE abs(1) OR b = (SELECT x FROM u)',
      'DELETE FROM t WHERE (1 OR a) AND b = (SELECT x FROM u)',
      `DELETE FROM t WHERE '1 OR' < (SELECT x FROM u)`,
    ],
  },
  {
    rule: 'a source without a column in such an OR',
    access: unreadU,
    covered: ['DELETE FROM t WHERE 1 OR (SELECT 1 FROM "U")'],
    near: ['DELETE FROM t WHERE (1 OR (SELECT 1 FROM w)) AND (SELECT 1 FROM u)'],
  },
  {
    rule: 'a query of columns alone behind IN',
    access: query,
    covered: [
      'DELETE FROM t WHERE a IN (SELECT rowid FROM u)',
      'DELETE FROM t WHERE (a, b) IN ( SELECT w.x, "y" FROM main.u AS w)',
    ],
    near: [
      'DELETE FROM t WHERE a IN (SELECT x FROM u WHERE y)',
      'DELETE FROM t WHERE a IN (SELECT DISTINCT x FROM u)',
      'DELETE FROM t WHERE a IN (SELECT x + 1 FROM u)',
      'DELETE FROM t WHERE a IN (SELECT x FROM u, w)',
      'DELETE FROM t WHERE a IN (SELECT 1)',
      'DELETE FROM t WHERE a = (SELECT x FROM u)',
    ],
  },
  {
    rule: 'a function in a further row of VALUES',
    access: callOfAbs,
    covered: ['VALUES (1), (2), (ABS(3))', 'INSERT INTO t VALUES ((1)), (abs(2))'],
    near: ['VALUES (abs(1)), (2)', 'VALUES (1), ((SELECT abs(2)))', 'SELECT abs(1), (2), (3)', 'VALUES (1), (sign(2))'],
  },
  {
    rule: 'the check of all rows for ADD COLUMN',
    access: "PRAGMA 'quick_check' 't' 'main' NULL",
    covered: ['EXPLAIN ALTER TABLE t ADD c CHECK (c)', 'explain query plan ALTER TABLE t ADD COLUMN c NOT NULL DEFAULT 1'],
    near: ['ALTER TABLE t DROP COLUMN c', 'SELECT 1 AS alter, 2 AS "add"'],
  },
];

describe('judgeStatementAnswers over accesses of the package alone', () =>
{
  for (const { rule, access, covered, near } of passedOver)
  {
    it(`excuses ${rule}, and none in a near statement`, () =>
    {
      const verdictOf = (statement) => judge({ statement: statement }, take(), take(access)).verdict;

      assert.deepEqual(covered.filter((statement) => verdictOf(statement) !== 'taken'), []);
      assert.deepEqual(near.filter((statement) => verdictOf(statement) !== 'fault'), []);
    });
  }

  it('excuses none of these where sqlite3 alone asks', () =>
  {
    for (const { access, covered } of passedOver)
    {
      assert.equal(judge({ statement: covered[0] }, take(access), take()).verdict, 'fault');
    }
  });

  it('names each access that only one of both asks for', () =>
  {
    assert.deepEqual(judge({ statement: 'SELECT 1' }, take(query, unreadU), take(query, columnOfU)), {
      verdict: 'fault',
      reasons: [`only sqlite3 asks for ${unreadU}`, `only the package asks for ${columnOfU}`],
    });
  });
});

describe('judgeStatementAnswers over a source of which no column is read', () =>
{
  const nested = { statement: 'SELECT 1 FROM (SELECT x FROM u)' };

  it('excuses it in both programs where the other one asks for a column of the table', () =>
  {
    assert.equal(judge(nested, take(query, columnOfU, unreadU), take(query, columnOfU)).verdict, 'taken');
    assert.equal(judge(nested, take(query, columnOfU), take(query, columnOfU, unreadU)).verdict, 'taken');
  });

  it('excuses it where the other one asks for the query of that name', () =>
  {
    const common = { statement: 'WITH c AS (SELECT 1) SELECT 1 FROM c' };
    const queryOfC = "SELECT NULL NULL NULL 'c'";

    assert.equal(judge(common, take(query, "READ 'c' '' NULL NULL", queryOfC), take(query, queryOfC)).verdict, 'taken');
    assert.equal(judge(common, take(query, "READ 'd' '' NULL NULL", queryOfC), take(query, queryOfC)).verdict, 'fault');
  });

  it('knows the schema table by both of its names', () =>
  {
    const [unread, column] = ["READ 'sqlite_schema' '' NULL NULL", "READ 'sqlite_master' 'sql' 'main' NULL"];

    assert.equal(judge(nested, take(query, column, unread), take(query, column)).verdict, 'taken');
  });

  it('excuses none that the other one does not ask for at all, nor any of a single query', () =>
  {
    assert.equal(judge(nested, take(query), take(query, unreadU)).verdict, 'fault');
    assert.equal(judge(nested, take(query, unreadU), take(query)).verdict, 'fault');
    assert.equal(
      judge({ statement: 'SELECT 1 FROM u' }, take(query, unreadU, columnOfU), take(query, columnOfU)).verdict,
      'fault',
    );
  });
});

describe('judgeStatementAnswers over the functions of a DEFAULT', () =>
{
  const judgeSchema = (schemaText, sqliteAnswer, packageAnswer) =>
  {
    return judge({ schemaText: schemaText, statement: 'SELECT a FROM t' }, sqliteAnswer, packageAnswer).verdict;
  };

  it('excuses one that sqlite3 alone asks for, and none outside of the DEFAULT', () =>
  {
    assert.equal(judgeSchema('CREATE TABLE t(a DEFAULT (1 + Abs(2)))', take(callOfAbs), take()), 'taken');
    assert.equal(judgeSchema('CREATE TABLE t(a DEFAULT 1 CHECK (abs(a)))', take(callOfAbs), take()), 'fault');
    assert.equal(judgeSchema('CREATE TABLE t(a DEFAULT (sign(1)))', take(callOfAbs), take()), 'fault');
    assert.equal(judgeSchema('CREATE TABLE t(a DEFAULT (abs(1)))', take(), take(callOfAbs)), 'fault');
  });
});

describe('judgeStatementAnswers over a refusal of the package alone', () =>
{
  const copy = 'INSERT INTO a SELECT * FROM b(1)';
  const raise = 'RAISE() may only be used within a trigger-program';
  const viewWithRaise = 'CREATE TABLE t(a)\nCREATE VIEW stops AS SELECT 1 AS a, RAISE(IGNORE) AS b';

  const cases = [
    { name: 'a row out of place', message: 'row value misused', isExcused: true },
    { name: 'a query of several columns', message: 'sub-select returns 2 columns - expected 1', isExcused: true },
    { name: 'a number that is too big', message: 'hex literal too big: 0x11223344556677889', isExcused: true },
    { name: 'an aggregate', message: 'misuse of aggregate: sum()', isExcused: true },
    { name: 'a collation', message: 'no such collation sequence: foo', isExcused: true },
    { name: 'a column', message: 'no such column: row value misused', isExcused: false },
    { name: 'a window function', message: 'misuse of window function row_number()', isExcused: false },
    { name: 'a RAISE of a view', message: raise, schemaText: viewWithRaise, isExcused: true },
    { name: 'a RAISE of the statement', message: raise, statement: 'SELECT RAISE(IGNORE)', isExcused: false },
    {
      name: 'a RAISE behind a view without one',
      message: raise,
      schemaText: 'CREATE VIEW v AS SELECT 1\nCREATE TRIGGER r INSERT ON t BEGIN SELECT RAISE(IGNORE); END',
      isExcused: false,
    },
    { name: 'arguments behind a table that is copied', message: "'b' is not a function", statement: copy, isExcused: true },
    {
      name: 'arguments behind a table that is not copied whole',
      message: "'b' is not a function",
      statement: 'INSERT INTO a SELECT x FROM b(1)',
      isExcused: false,
    },
    {
      name: 'arguments behind a table that is only read',
      message: "'b' is not a function",
      statement: 'SELECT * FROM b(1)',
      isExcused: false,
    },
    { name: 'arguments behind another table', message: "'c' is not a function", statement: copy, isExcused: false },
  ];

  for (const { name, message, statement = 'SELECT 1', schemaText, isExcused } of cases)
  {
    it(`${isExcused ? 'takes' : 'takes no'} fault in ${name} for an unseen one`, () =>
    {
      const { verdict } = judge({ statement: statement, schemaText: schemaText }, take(), refuse(message));

      assert.equal(verdict, isExcused ? 'unseen fault' : 'fault');
    });
  }

  it('takes no refusal of both, and none of sqlite3 alone, for an unseen fault', () =>
  {
    const refusal = refuse('row value misused');

    assert.equal(judge({ statement: 'SELECT 1' }, refusal, refusal).verdict, 'refused');
    assert.equal(judge({ statement: 'SELECT 1' }, refusal, take()).verdict, 'fault');
  });
});

describe('judgeStatementAnswers over the place of an error', () =>
{
  const message = 'no such column: d';
  const place = '\n  d\n  ^--- error here';
  const trigger = 'CREATE TRIGGER r AFTER INSERT ON t BEGIN SELECT 1; END';

  const judgePlaces = (texts, sqlitePlace, packagePlace) =>
  {
    return judge(texts, refuse(message, sqlitePlace), refuse(message, packagePlace)).verdict;
  };

  it('excuses one that sqlite3 forgets where a change of rows may run a program for each row', () =>
  {
    const change = 'EXPLAIN INSERT INTO t VALUES (d)';

    assert.equal(judgePlaces({ statement: change, schemaText: trigger }, '', place), 'refused');
    assert.equal(judgePlaces({ statement: change, schemaText: 'PRAGMA foreign_keys = ON' }, '', place), 'refused');
    assert.equal(judgePlaces({ statement: change }, '', place), 'fault');
    assert.equal(judgePlaces({ statement: change, schemaText: trigger }, place, ''), 'fault');
    assert.equal(judgePlaces({ statement: 'SELECT d', schemaText: trigger }, '', place), 'fault');
  });

  it('excuses one of an ALTER TABLE that adds a CHECK alone', () =>
  {
    assert.equal(judgePlaces({ statement: 'ALTER TABLE t ADD c CHECK (d)' }, place, ''), 'refused');
    assert.equal(judgePlaces({ statement: 'ALTER TABLE t ADD c AS (d)' }, place, ''), 'fault');
    assert.equal(judgePlaces({ statement: 'ALTER TABLE t DROP d' }, place, ''), 'fault');
  });

  it('counts the other one of two numbers written alike as another fault', () =>
  {
    const big = '0X10000000000000000';
    const judgeNumbers = (statement, literal) =>
    {
      const fault = `hex literal too big: ${literal}`;

      return judge({ statement: statement }, refuse(fault, `\n  ${big}`), refuse(fault, place)).verdict;
    };

    assert.equal(judgeNumbers(`SELECT CASE ${big} WHEN 1 THEN ${big} END`, big), 'refused for another fault');
    assert.equal(judgeNumbers(`SELECT CASE ${big} WHEN 1 THEN -${big} END`, `-${big}`), 'refused for another fault');
    assert.equal(judgeNumbers(`SELECT ${big}`, big), 'fault');
    assert.equal(judgePlaces({ statement: 'SELECT d, d' }, '', place), 'fault');
  });

  it('excuses no other message', () =>
  {
    const texts = { statement: 'INSERT INTO t VALUES (d)', schemaText: trigger };

    assert.equal(judge(texts, refuse('no such table: d'), refuse(message)).verdict, 'refused for another fault');
  });
});
