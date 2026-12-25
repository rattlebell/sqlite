import { toHex } from '../interop/values.mjs';
import { isChangingSql } from './sql-text.mjs';
import { judgeSqllogictest, readSqllogictest } from './sqllogictest.mjs';
import { judgeTclTest, readTclTests } from './tcl-tests.mjs';

// Runs the records of the test files. The database behind a record that did not do what it should is not the one the
// next records were written for, so those count as left out until the file begins a new one.

const formats = {
  sqllogictest: { read: readSqllogictest, judge: judgeSqllogictest },
  sqlite: { read: readTclTests, judge: judgeTclTest },
};

const afterGap = {
  leftOut: 'stands behind one that is left out and may change the database',
  unsupported: 'stands behind a change that is unsupported',
  failed: 'stands behind a change that failed',
  ended: 'stands behind one at which the program ended or hung',
};

const addCount = (counts, reason, count) =>
{
  if (count > 0)
  {
    counts.set(reason, (counts.get(reason) ?? 0) + count);
  }
};

// The setup of a test is no test of its own, so only a fault of it counts.
const countTests = ({ expectation }) => (expectation.type === 'taken' || expectation.type === 'any' ? 0 : 1);

// file is { name, format, text }, with a key of formats. startEngine starts one of engines.mjs. The outcome is
// { name, passed, unsupported, leftOut, failures }, where leftOut counts by reason and a failure is
// { place, fault, sql }.
export const runFile = async ({ name, format, text }, startEngine) =>
{
  const { read, judge } = formats[format];
  const steps = read(text);
  const labels = new Map();
  const outcome = { name: name, passed: 0, unsupported: 0, leftOut: new Map(), failures: [] };
  let engine = await startEngine();
  let gap = null;

  const fail = (record, fault) =>
  {
    outcome.failures.push({ place: `${name}:${record.line}`, fault: fault, sql: record.sql });
  };

  const runRecord = async (record) =>
  {
    let answer = null;

    try
    {
      answer = await engine.run(record.sql);
    }
    catch (error)
    {
      fail(record, error.message);
      gap = afterGap.ended;
      await engine.close();
      engine = await startEngine();

      return;
    }

    if (answer.failure?.isUnsupported)
    {
      outcome.unsupported += 1;
      gap = isChangingSql(answer.failure.rest) ? afterGap.unsupported : null;

      return;
    }

    const fault = judge(record, answer, labels);

    if (fault === null)
    {
      outcome.passed += countTests(record);

      return;
    }

    fail(record, fault);
    gap = isChangingSql(record.sql) ? afterGap.failed : null;
  };

  try
  {
    await engine.open();

    for (const step of steps)
    {
      if (step.type === 'reset')
      {
        await engine.open(step);
        gap = null;
      }
      else if (step.type === 'clear')
      {
        const { rows } = await engine.run('PRAGMA foreign_keys');
        await engine.open();
        await engine.run(`PRAGMA foreign_keys = ${toHex(rows[0][0])}`);
        gap = null;
      }
      else if (step.type === 'leftOut')
      {
        addCount(outcome.leftOut, step.reason, step.count);
        gap ??= step.isChanging ? afterGap.leftOut : null;
      }
      else if (gap !== null)
      {
        addCount(outcome.leftOut, gap, step.type === 'record' ? countTests(step) : 0);
      }
      else if (step.type === 'reopen')
      {
        await engine.reopen();
      }
      else
      {
        await runRecord(step);
      }
    }
  }
  finally
  {
    await engine.close();
  }

  return outcome;
};

// The results of run for each item, in the order of the items, with at most limit of them at once.
export const mapAtOnce = async (items, limit, run) =>
{
  const results = [];
  const waiting = [...items.entries()];

  const work = async () =>
  {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift())
    {
      const [i, item] = next;
      results[i] = await run(item);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work));

  return results;
};
