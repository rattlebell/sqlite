import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import { findRefusal } from '../syntax/refusals.mjs';
import { judgePreparation, parsePlannerRefusals } from './refusals.mjs';
import { readmePath } from './sessions.mjs';

const plannerRefusals = parsePlannerRefusals(await readFile(readmePath, 'utf8'));

const refuse = (message) =>
{
  return { isTaken: false, message: message, place: '' };
};

describe('parsePlannerRefusals', () =>
{
  it('finds every message of where.c, wherecode.c, build.c, and expr.c that the README leaves to the planner', () =>
  {
    const messages = [
      'no query solution',
      'too many RIGHT JOINs',
      'at most 64 tables in a join',
      'too many FROM clause terms, max: 200',
      'more than 32767 aggregate terms',
    ];

    assert.deepEqual(messages.filter((message) => findRefusal(plannerRefusals, message) === null), []);
    assert.equal(plannerRefusals.length, messages.length);
  });
});

describe('judgePreparation', () =>
{
  const taken = { isTaken: true };

  it('leaves a message of the planner alone, and finds a fault in any other that only sqlite3 has', () =>
  {
    assert.equal(judgePreparation(plannerRefusals, refuse('more than 9 aggregate terms'), taken).verdict, 'left');
    assert.deepEqual(judgePreparation(plannerRefusals, refuse('no such table: a'), taken), {
      verdict: 'fault',
      reasons: ['only sqlite3 refuses it'],
    });
  });

  it('takes a refusal of both for another fault, whichever message sqlite3 has', () =>
  {
    for (const message of ['no query solution', 'no such table: a'])
    {
      const { verdict } = judgePreparation(plannerRefusals, refuse(message), refuse('no such column: b'));

      assert.equal(verdict, 'refused for another fault');
    }
  });
});
