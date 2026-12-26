import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mapAtOnce, runFile } from './runner.mjs';

// An engine that takes every statement but for those that answers names, by a failure or by an error to throw. As the
// test program, it takes none before the first open.
const startScriptedEngine = (answers, calls) => async () =>
{
  let isOpen = false;

  return {
    open: async () =>
    {
      calls.push('open');
      isOpen = true;
    },
    reopen: async () => calls.push('reopen'),
    close: async () => calls.push('close'),

    run: async (sql) =>
    {
      assert.ok(isOpen, `no database is open for ${sql}`);
      calls.push(sql);
      const answer = answers[sql];

      if (answer instanceof Error)
      {
        throw answer;
      }

      return { rows: [['i:1']], failure: null, ...answer };
    },
  };
};

const run = async (lines, answers, format = 'sqlite') =>
{
  const calls = [];
  const file = { name: 'a.test', format: format, text: lines.join('\n') };
  const outcome = await runFile(file, startScriptedEngine(answers, calls));

  return { ...outcome, leftOut: Object.fromEntries(outcome.leftOut), calls: calls };
};

const select = 'do_execsql_test 1 {SELECT 1} 1';

describe('runFile', () =>
{
  it('counts what passes and what fails, and goes on behind a query that failed', async () =>
  {
    const outcome = await run([select, 'do_execsql_test 1 {SELECT 2} 2', select], {});

    assert.equal(outcome.passed, 2);
    assert.deepEqual(outcome.failures, [{ place: 'a.test:2', fault: 'gives other rows', sql: 'SELECT 2' }]);
    assert.deepEqual(outcome.calls, ['open', 'SELECT 1', 'SELECT 2', 'SELECT 1', 'close']);
  });

  it('leaves out what stands behind a change that failed, until the next database', async () =>
  {
    const answers = { 'CREATE TABLE t(a)': { failure: { message: 'no' } } };
    const lines = ['execsql {CREATE TABLE t(a)}', select, select, 'execsql {SELECT 2}', 'reset_db', select];
    const outcome = await run(lines, answers);

    assert.equal(outcome.passed, 1);
    assert.equal(outcome.failures.length, 1);
    assert.deepEqual(outcome.leftOut, { 'stands behind a change that failed': 2 });
    assert.deepEqual(outcome.passedOverPlaces, ['a.test:2', 'a.test:3', 'a.test:4']);
  });

  it('takes an answer that the judge cannot spell for a fault of its record, and goes on', async () =>
  {
    const lines = ['query T nosort', 'SELECT 1.0', '----', '1.0', '', 'query I nosort', 'SELECT 1', '----', '1'];
    const outcome = await run(lines, { 'SELECT 1.0': { rows: [['r:3ff0000000000000']] } }, 'sqllogictest');

    assert.equal(outcome.passed, 1);
    assert.deepEqual(outcome.failures.map(({ place }) => place), ['a.test:1']);
    assert.match(outcome.failures[0].fault, /a real in a column of texts/u);
    assert.deepEqual(outcome.calls, ['open', 'SELECT 1.0', 'SELECT 1', 'close']);
  });

  it('counts what is unsupported, and leaves out what stands behind it where it would change something', async () =>
  {
    const refuse = (rest) => ({ failure: { stage: 'unsupported', message: 'no', rest: rest } });
    const query = await run([select, select], { 'SELECT 1': refuse('SELECT 1') });
    const change = await run([select, select], { 'SELECT 1': refuse('DELETE FROM t') });

    assert.deepEqual([query.unsupported, query.leftOut], [2, {}]);
    assert.deepEqual([change.unsupported, change.leftOut], [1, { 'stands behind a change that is unsupported': 1 }]);
  });

  it('leaves out what stands behind a block that may change the database', async () =>
  {
    const outcome = await run(['do_test 1 { set x [execsql {DELETE FROM t}] } {}', select, 'reset_db', select], {});

    assert.equal(outcome.passed, 1);
    assert.deepEqual(outcome.leftOut, {
      'needs a run of Tcl': 1,
      'stands behind one that is left out and may change the database': 1,
    });
  });

  it('starts a new program behind one that ended or hung', async () =>
  {
    const outcome = await run([select, select, 'reset_db', 'execsql {SELECT 3}'], { 'SELECT 1': new Error('it hung') });

    assert.deepEqual(outcome.failures.map(({ place, fault }) => [place, fault]), [['a.test:1', 'it hung']]);
    assert.deepEqual(outcome.leftOut, { 'stands behind one at which the program ended or hung': 1 });
    assert.deepEqual(outcome.calls, ['open', 'SELECT 1', 'close', 'open', 'open', 'SELECT 3', 'close']);
  });

  it('opens a database in the new program before a clear asks it for a setting', async () =>
  {
    const outcome = await run([select, 'drop_all_tables', select], { 'SELECT 1': new Error('it ended') });

    assert.deepEqual(outcome.failures.map(({ place }) => place), ['a.test:1', 'a.test:3']);
    assert.deepEqual(outcome.calls, [
      'open', 'SELECT 1', 'close', 'open', 'PRAGMA foreign_keys', 'open', 'PRAGMA foreign_keys = 1', 'SELECT 1',
      'close', 'open', 'close',
    ]);
  });

  it('keeps whether foreign keys count over a clear', async () =>
  {
    const outcome = await run(['drop_all_tables'], {});

    assert.deepEqual(outcome.calls, ['open', 'PRAGMA foreign_keys', 'open', 'PRAGMA foreign_keys = 1', 'close']);
  });
});

describe('mapAtOnce', () =>
{
  it('gives the results in the order of the items, with no more at once than the limit', async () =>
  {
    let running = 0;
    let most = 0;
    const results = await mapAtOnce([3, 1, 2, 0], 2, async (item) =>
    {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, item));
      running -= 1;

      return item * 10;
    });

    assert.deepEqual(results, [30, 10, 20, 0]);
    assert.equal(most, 2);
  });
});
