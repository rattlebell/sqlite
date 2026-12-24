import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  askPackage, compareAnswers, expectNoFaults, expectSameVerdicts, formatAnswers, loadRows, pickTexts,
} from './judging.mjs';

const taken = { isTaken: true };

const refuse = (message, place = '') =>
{
  return { isTaken: false, message: message, place: place };
};

const toHex = (text) => Buffer.from(text).toString('hex');

// A live program that gives answer to whatever it is asked.
const createProgram = (answer) =>
{
  return { name: 'program', ask: async () => answer };
};

describe('compareAnswers', () =>
{
  const syntaxError = refuse('near "a": syntax error', 'here');
  const nameError = refuse('no such table: a');

  const cases = [
    { name: 'both take it', sqlite: taken, package: taken, verdict: 'taken', reasons: [] },
    {
      name: 'only the package refuses it',
      sqlite: taken,
      package: nameError,
      verdict: 'fault',
      reasons: ['only the package refuses it'],
    },
    { name: 'both say the same', sqlite: syntaxError, package: syntaxError, verdict: 'refused', reasons: [] },
    {
      name: 'the places differ',
      sqlite: syntaxError,
      package: refuse(syntaxError.message),
      verdict: 'fault',
      reasons: ['the places of the error differ'],
    },
    { name: 'the package leaves it to others', sqlite: nameError, package: taken, verdict: 'left', reasons: [] },
    {
      name: 'the messages differ',
      sqlite: nameError,
      package: syntaxError,
      verdict: 'refused for another fault',
      reasons: ['the messages differ'],
    },
  ];

  for (const testCase of cases)
  {
    it(`finds "${testCase.verdict}" where ${testCase.name}`, () =>
    {
      assert.deepEqual(compareAnswers(testCase.sqlite, testCase.package, () => null), {
        verdict: testCase.verdict,
        reasons: testCase.reasons,
      });
    });
  }

  it('finds a fault where the refusal by sqlite3 is one, whatever the package says instead', () =>
  {
    const asked = [];

    for (const packageAnswer of [taken, syntaxError])
    {
      const judged = compareAnswers(nameError, packageAnswer, (...answers) =>
      {
        asked.push(answers);

        return 'nobody else finds it';
      });

      assert.deepEqual(judged, { verdict: 'fault', reasons: ['nobody else finds it'] });
    }

    assert.deepEqual(asked, [[nameError, taken], [nameError, syntaxError]]);
  });

  it('asks for no such fault where sqlite3 takes a statement or both say the same', () =>
  {
    const answers = [[taken, taken], [taken, nameError], [nameError, nameError], [syntaxError, refuse(syntaxError.message)]];

    for (const [sqliteAnswer, packageAnswer] of answers)
    {
      compareAnswers(sqliteAnswer, packageAnswer, () => assert.fail('it is asked'));
    }
  });
});

describe('askPackage', () =>
{
  const about = { statement: 'SELECT a', state: 'taken' };

  it('gives the words behind the state', async () =>
  {
    assert.deepEqual(await askPackage(createProgram('ok taken 8 -'), 'prepare', about), {
      isTaken: true,
      words: ['8', '-'],
    });
    assert.deepEqual(await askPackage(createProgram('ok taken'), 'prepare', about), { isTaken: true, words: [] });
  });

  it('reads a refusal with its place, and one that has none', async () =>
  {
    const message = 'no such column: a';

    assert.deepEqual(
      await askPackage(createProgram(`ok refused 7 ${toHex(message)}`), 'prepare', about),
      refuse(message, '\n  SELECT a\n         ^--- error here'),
    );
    assert.deepEqual(
      await askPackage(createProgram(`ok refused - ${toHex(message)}`), 'prepare', about),
      refuse(message),
    );
  });

  it('fails for any other state with the statement and what the package says of it', async () =>
  {
    const program = createProgram(`ok broken ${toHex('malformed database schema (t)')}`);

    await assert.rejects(askPackage(program, 'change', about), /SELECT a: malformed database schema \(t\)/u);
    await assert.rejects(askPackage(createProgram('ok empty'), 'prepare', about), /SELECT a/u);
  });
});

describe('loadRows', () =>
{
  it('gives the rows of a query, and fails with the message where sqlite3 refuses it', async () =>
  {
    assert.deepEqual(await loadRows({ sqlite: createProgram('i:1\ni:2') }, 'SELECT a FROM t'), ['i:1', 'i:2']);
    const refusing = { sqlite: createProgram('Parse error near line 1 of <heredoc>: no such table: t') };

    await assert.rejects(loadRows(refusing, 'SELECT a FROM t'), {
      message: 'sqlite3 refuses SELECT a FROM t: no such table: t',
    });
  });
});

describe('formatAnswers', () =>
{
  it('names both programs, each with what it takes or its message and the place', () =>
  {
    assert.deepEqual(formatAnswers(taken, refuse('no such table: a', '\n  a\n  ^')), [
      'sqlite3: takes it',
      'package: no such table: a\n  a\n  ^',
    ]);
  });
});

describe('expectNoFaults', () =>
{
  it('fails with the first texts and the number of all', () =>
  {
    expectNoFaults([]);
    const faults = Array.from({ length: 30 }, (_, i) => `fault ${i}.`);

    assert.throws(() => expectNoFaults(faults), ({ message }) =>
    {
      return message.startsWith('30 faults:\n\nfault 0.') && message.includes('fault 9.') && !message.includes('fault 10.');
    });
  });
});

describe('expectSameVerdicts', () =>
{
  const buildJudgements = (counts) =>
  {
    return Object.entries(counts).flatMap(([verdict, count]) =>
      Array.from({ length: count }, (_, i) => ({ verdict: verdict, text: `${verdict} ${i}` })),
    );
  };

  it('takes another fault up to the share of what both refuse, and none above it', () =>
  {
    const others = 'refused for another fault';

    expectSameVerdicts(buildJudgements({ refused: 98, [others]: 2 }), 0.02);
    // What both take does not count.
    const judgements = buildJudgements({ taken: 1000, left: 1000, refused: 97, [others]: 3 });

    assert.throws(() => expectSameVerdicts(judgements, 0.02), /another fault for 3 of 100 .*\n\nrefused for another fault 0/u);
  });

  it('takes no fault', () =>
  {
    const judgements = buildJudgements({ taken: 1000, fault: 1 });

    assert.throws(() => expectSameVerdicts(judgements, 1), /1 faults:\n\nfault 0/u);
    assert.deepEqual(pickTexts(judgements, 'fault'), ['fault 0']);
  });
});
