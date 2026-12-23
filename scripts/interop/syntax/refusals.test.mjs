import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findLimitedPrograms, findRefusal, judgeAnswers, parseRefusalTables } from './refusals.mjs';

const refusalTables = parseRefusalTables(
  [
    '| Message | What `parse` takes and SQLite refuses in the same words |',
    '| ------- | ------------------------------------------------------- |',
    '| `near "…": syntax error` |  |',
    '| `… columns assigned … values` | a subquery |',
    '| `IN(...) element has … - expected …` |  |',
    '',
    '| Message of SQLite alone | What decides it |',
    '| ----------------------- | --------------- |',
    '| `no such table: …` | the schema |',
  ].join('\n'),
);

const taken = { isTaken: true };

const refuse = (message, place = '') =>
{
  return { isTaken: false, message: message, place: place };
};

describe('parseRefusalTables', () =>
{
  it('says which messages of parse SQLite gives for the schema too', () =>
  {
    assert.deepEqual(
      refusalTables.ofParser.map((refusal) => refusal.isAlsoOfSchema),
      [false, true, false],
    );
  });

  it('reads the messages of SQLite alone from the second table', () =>
  {
    assert.deepEqual(
      refusalTables.ofSchema.map((refusal) => refusal.message),
      ['no such table: …'],
    );
  });
});

describe('findRefusal', () =>
{
  const refusals = refusalTables.ofParser;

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
  const unlistedError = refuse('a new message');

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
    { name: 'no row has the message of parse', parser: schemaError, sqlite: schemaError, verdict: 'fault' },
    { name: 'no row has what sqlite3 alone says', parser: taken, sqlite: unlistedError, verdict: 'fault' },
    { name: 'no row has what sqlite3 says first', parser: syntaxError, sqlite: unlistedError, verdict: 'fault' },
  ];

  for (const testCase of cases)
  {
    it(`finds "${testCase.verdict}" where ${testCase.name}`, () =>
    {
      assert.equal(judgeAnswers(refusalTables, testCase.parser, testCase.sqlite).verdict, testCase.verdict);
    });
  }
});

describe('findLimitedPrograms', () =>
{
  const limitMessage = 'too many terms, max: 200';
  const tables = parseRefusalTables(
    [
      '| Message | What `parse` takes and SQLite refuses in the same words |',
      '| ------- | ------------------------------------------------------- |',
      '| `too many terms, max: …` | a query SQLite merges with its subqueries |',
      '',
      '| Message of SQLite alone | What decides it |',
      '| ----------------------- | --------------- |',
      '| `no such table: …` | the schema |',
    ].join('\n'),
  );
  const limited = refuse(limitMessage);
  const schemaError = refuse('no such table: a');

  const cases = [
    { name: 'both keep to it', parser: limited, sqlite: limited, programs: 'both' },
    { name: 'both take', parser: taken, sqlite: taken, programs: 'neither' },
    { name: 'sqlite3 misses a name below it', parser: taken, sqlite: schemaError, programs: 'neither' },
    { name: 'sqlite3 misses a name past it', parser: limited, sqlite: schemaError, programs: 'parse alone' },
    { name: 'parse takes one more', parser: taken, sqlite: limited, programs: 'sqlite3 alone' },
  ];

  for (const testCase of cases)
  {
    it(`finds "${testCase.programs}" where ${testCase.name}`, () =>
    {
      assert.equal(findLimitedPrograms(tables, limitMessage, testCase.parser, testCase.sqlite), testCase.programs);
    });
  }

  it('sees what judgeAnswers lets pass, a limit of parse that is one too low or too high', () =>
  {
    assert.equal(judgeAnswers(tables, limited, schemaError).verdict, 'refused for another fault');
    assert.equal(judgeAnswers(tables, taken, limited).verdict, 'left to the schema');
  });
});
