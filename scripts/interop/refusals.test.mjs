import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findRefusal, judgeAnswers, parseRefusalTable } from './refusals.mjs';

const refusals = parseRefusalTable(
  [
    '| Message | What `parse` takes and SQLite refuses in the same words |',
    '| ------- | ------------------------------------------------------- |',
    '| `near "…": syntax error` |  |',
    '| `… columns assigned … values` | a subquery |',
    '| `IN(...) element has … - expected …` |  |',
  ].join('\n'),
);

const taken = { isTaken: true };

const refuse = (message, place = '') =>
{
  return { isTaken: false, message: message, place: place };
};

describe('parseRefusalTable', () =>
{
  it('says which messages SQLite gives for the schema too', () =>
  {
    assert.deepEqual(
      refusals.map((refusal) => refusal.isAlsoOfSchema),
      [false, true, false],
    );
  });
});

describe('findRefusal', () =>
{
  it('takes any text for the mark, also one over lines, and every other sign as it is', () =>
  {
    assert.equal(findRefusal(refusals, `near "'a\nb'": syntax error`), refusals[0]);
    assert.equal(findRefusal(refusals, 'IN(...) element has 1 term - expected 2'), refusals[2]);
    assert.equal(findRefusal(refusals, 'IN(abc) element has 1 term - expected 2'), null);
  });

  it('takes no message that only holds the words', () =>
  {
    assert.equal(findRefusal(refusals, 'near "a": syntax error or not'), null);
  });
});

describe('judgeAnswers', () =>
{
  const syntaxError = refuse('near "a": syntax error', 'here');
  const schemaError = refuse('no such table: a');
  const sizeError = refuse('2 columns assigned 1 values');

  const cases = [
    { name: 'both take', parser: taken, sqlite: taken, verdict: 'taken' },
    { name: 'both refuse in the same words', parser: syntaxError, sqlite: syntaxError, verdict: 'refused' },
    { name: 'sqlite3 misses a name', parser: taken, sqlite: schemaError, verdict: 'left to the schema' },
    { name: 'sqlite3 refuses in words of both', parser: taken, sqlite: sizeError, verdict: 'left to the schema' },
    { name: 'a name goes first', parser: syntaxError, sqlite: schemaError, verdict: 'refused for another fault' },
    { name: 'words of both go first', parser: syntaxError, sqlite: sizeError, verdict: 'refused for another fault' },
    { name: 'only sqlite3 refuses the words', parser: taken, sqlite: syntaxError, verdict: 'fault' },
    { name: 'only parse refuses', parser: syntaxError, sqlite: taken, verdict: 'fault' },
    { name: 'the messages differ', parser: sizeError, sqlite: syntaxError, verdict: 'fault' },
    { name: 'the places differ', parser: syntaxError, sqlite: refuse(syntaxError.message), verdict: 'fault' },
    { name: 'no row has the message', parser: schemaError, sqlite: schemaError, verdict: 'fault' },
  ];

  for (const testCase of cases)
  {
    it(`finds "${testCase.verdict}" where ${testCase.name}`, () =>
    {
      assert.equal(judgeAnswers(refusals, testCase.parser, testCase.sqlite).verdict, testCase.verdict);
    });
  }
});
