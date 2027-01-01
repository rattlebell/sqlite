import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { encodeReal, encodeText } from '../interop/values.mjs';
import { isExpectedResult, judgeTclTest, readTclTests } from './tcl-tests.mjs';

const text = (value) => encodeText(value, 'UTF-8');

const summarize = (script) =>
{
  return readTclTests(script).map((step) =>
  {
    if (step.type === 'record')
    {
      return [step.line, step.expectation.type, step.sql.trim(), step.expectation.text ?? ''];
    }

    return step.type === 'leftOut' ? [step.line, step.count, step.reason, step.isChanging] : step.type;
  });
};

describe('readTclTests', () =>
{
  it('reads the three kinds of tests', () =>
  {
    const script = [
      'source tester.tcl', 'do_execsql_test 1.0 {', '  SELECT 1', '} {1', '  2}', 'do_execsql_test 1.1 {SELECT 3}',
      'do_catchsql_test 1.2 {SELECT x} {1 {no such column: x}}',
      'do_test 1.3 { execsql {CREATE TABLE t(a)}; db eval {SELECT 4} } [list 4 {5 6}]',
      'do_test 1.4 { catchsql "SELECT 5" } {0 5}', 'execsql {DROP TABLE t}', 'finish_test', 'execsql {SELECT 6}',
    ].join('\n');

    assert.deepEqual(summarize(script), [
      [1, 0, 'needs a run of Tcl', false],
      [2, 'rows', 'SELECT 1', '1 2'],
      [6, 'rows', 'SELECT 3', ''],
      [7, 'caught', 'SELECT x', '1 {no such column: x}'],
      [8, 'taken', 'CREATE TABLE t(a)', ''],
      [8, 'rows', 'SELECT 4', '4 {5 6}'],
      [9, 'caught', 'SELECT 5', '0 5'],
      [10, 'taken', 'DROP TABLE t', ''],
    ]);
  });

  const leftOut = [
    ['do_execsql_test 1 "SELECT $x" {}', [1, 'needs a run of Tcl', false]],
    ['do_execsql_test 1 {SELECT 1} [expr 1]', [1, 'needs a run of Tcl', false]],
    ['do_execsql_test 1 {INSERT INTO t VALUES ($x)} {}', [1, 'binds a variable of Tcl', true]],
    ['do_execsql_test 1 {SELECT randstr(1, 2)} {}', [1, 'calls a function of the test program of SQLite', false]],
    ['do_execsql_test -db db2 1 {SELECT 1} {1}', [1, 'needs a second connection', false]],
    ['do_test 1 { execsql {SELECT 1} db2 } {1}', [1, 'needs a second connection', false]],
    ['do_eqp_test 1 {SELECT 1} {SCAN}', [1, 'compares a plan', false]],
    ['do_test 1 { set x [execsql {DELETE FROM t}] } {}', [1, 'needs a run of Tcl', true]],
    ['foreach x {1 2} {\n do_test 1 { expr $x } 1\n do_test 2 { expr $x } 1\n}', [2, 'needs a run of Tcl', false]],
    ['db function f f', [0, 'needs a run of Tcl', true]],
    ['some_command', [0, 'needs a run of Tcl', true]],
  ];

  for (const [script, expected] of leftOut)
  {
    it(`leaves out ${script.split('\n')[0]}`, () =>
    {
      assert.deepEqual(summarize(script).filter((step) => step[0] === 1), [[1, ...expected]]);
    });
  }

  const unsteady = [
    ['CREATE TABLE t(a); SELECT CURRENT_TIME IS NOT FALSE', 'has an answer that depends on the hour of the day'],
    ['SELECT DISTINCT abs(random())%5 AS r1 FROM t ORDER BY r1', 'has an answer that depends on chance'],
  ];

  for (const [sql, reason] of unsteady)
  {
    it(`runs ${sql}, and leaves out its answer`, () =>
    {
      assert.deepEqual(summarize(`do_execsql_test 1 {${sql}} {1}`), [[1, 1, reason, false], [1, 'taken', sql, '']]);
    });
  }

  it('judges the call of a procedure by its body', () =>
  {
    assert.deepEqual(summarize('proc p {} { expr 1 }\nproc q {} { execsql $x }\np\nq'), [
      [3, 0, 'needs a run of Tcl', false],
      [4, 0, 'needs a run of Tcl', true],
    ]);
  });

  it('undoes what the first commands of a test did that is left out', () =>
  {
    assert.deepEqual(summarize('do_test 1 { execsql {SELECT 1}; reset_db; set x } {}'), [
      [1, 1, 'needs a run of Tcl', true],
    ]);
  });

  it('begins a new database, or takes the same one again', () =>
  {
    const script = [
      'reset_db', 'db close', 'sqlite3 db test.db', 'catch { db close }', 'forcedelete test.db', 'sqlite3 db test.db',
      'sqlite3 db :memory:', 'drop_all_tables', "execsql {ATTACH ':memory:' AS a}", 'drop_all_tables',
    ].join('\n');

    assert.deepEqual(summarize(script), [
      'reset', 'reopen', 'reset', 'reset', 'clear', [9, 'taken', "ATTACH ':memory:' AS a", ''],
      [10, 0, 'needs a run of Tcl', true],
    ]);
  });

  it('follows ifcapable by what the port has', () =>
  {
    const script = 'ifcapable {!vtab || stat4 && view} {execsql {SELECT 1}} else {execsql {SELECT 2}}\n' +
      'ifcapable !stat4&view {execsql {SELECT 3}}\n' +
      'ifcapable !windowfunc { finish_test; return }\nexecsql {SELECT 4}';

    assert.deepEqual(summarize(script), [
      [1, 'taken', 'SELECT 2', ''], [2, 'taken', 'SELECT 3', ''], [4, 'taken', 'SELECT 4', ''],
    ]);
  });

  it('refuses a condition with parentheses, which no file has', () =>
  {
    assert.throws(() => readTclTests('ifcapable (vtab||view)&&stat4 {}'), /that this runner does not read: \(vtab/u);
  });

  it('gives each record the text for NULL that holds at its place', () =>
  {
    const records = readTclTests('execsql {SELECT 1}\ndb nullvalue -\nexecsql {SELECT 2}\nreset_db\nexecsql {SELECT 3}')
      .filter((step) => step.type === 'record');

    assert.deepEqual(records.map((record) => record.expectation.nullText), ['', '-', '']);
  });
});

describe('isExpectedResult', () =>
{
  const pairs = [
    ['1 2', '1 2', true], ['1 2', '1 3', false], ['0.1', '0.10000000000000001', true],
    ['a 12 b', '/a # b/', true], ['a b', '/a # b/', false], ['a b', '~/a # b/', true], ['a\nb', '/a.b/', true],
    ['xaby', '/*a?y*/', true], ['xaby', '*ab*', true], ['xaby', '~*ab*', false], ['a.c', '*a.c*', true],
    ['abc', '*a.c*', false], ['10 95', '#/10 100/', true], ['10 80', '#/10 100/', false], ['10', '#/10 100/', false],
    ['4', '#/3..5/', true], ['6', '#/3..5/', false],
  ];

  for (const [result, expected, isExpected] of pairs)
  {
    it(`${isExpected ? 'takes' : 'refuses'} ${JSON.stringify(result)} for ${expected}`, () =>
    {
      assert.equal(isExpectedResult(result, expected), isExpected);
    });
  }
});

describe('judgeTclTest', () =>
{
  const judge = (type, expected, answer) =>
  {
    const record = { expectation: { type: type, text: expected, nullText: 'nil' } };

    return judgeTclTest(record, { rows: [], failure: null, ...answer });
  };
  const failure = { message: 'no such table: t' };

  it('compares each kind of value as Tcl has it', () =>
  {
    const row = ['null', 'i:1', encodeReal(2), text('a b'), text('c\0d'), 'b:4142'];

    assert.equal(judge('rows', 'nil 1 2.0 {a b} c AB', { rows: [row] }), null);
    assert.equal(judge('rows', 'nil 1', { rows: [row] }), 'gives other rows');
    assert.equal(judge('rows', '', { failure: failure }), 'fails: no such table: t');
  });

  it('compares the message of a failure that a test waits for', () =>
  {
    assert.equal(judge('caught', '1 {no such table: t}', { failure: failure }), null);
    assert.equal(judge('caught', '1 {no}', { failure: failure }), 'gives another message: no such table: t');
    assert.equal(judge('caught', '0 {}', { failure: failure }), 'fails: no such table: t');
    assert.equal(judge('caught', '0 {1 2}', { rows: [['i:1'], ['i:2']] }), null);
    assert.equal(judge('caught', '1 {no}', {}), 'gives other rows');
  });

  it('holds the setup of a test to whether it is taken, but for a caught one', () =>
  {
    assert.equal(judge('taken', undefined, { rows: [['i:1']] }), null);
    assert.equal(judge('taken', undefined, { failure: failure }), 'fails: no such table: t');
    assert.equal(judge('any', undefined, { failure: failure }), null);
  });
});
