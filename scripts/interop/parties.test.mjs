import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BUSY, createHeldParty, DONE, STALE } from './parties.mjs';

const createParty = (name, staleOutcome, outcome) =>
{
  return { name: name, staleOutcome: staleOutcome, write: async () => outcome };
};

describe('createHeldParty', () =>
{
  const hold = (outcome, partnerOutcome, compared = []) => createHeldParty(
    createParty('the pager', STALE, outcome),
    createParty('sqlite3', BUSY, partnerOutcome),
    async (what) => compared.push(what),
  );

  it('gives the outcome of the party, and compares what both left', async () =>
  {
    const compared = [];

    assert.equal(await hold(DONE, DONE, compared).write(7), DONE);
    assert.deepEqual(compared, ['behind the pager against sqlite3 in write(7)']);
  });

  it('takes the word of each for a transaction that is behind a commit', async () =>
  {
    assert.equal(await hold(STALE, BUSY).write(7), STALE);
  });

  it('fails where the partner answers something else', async () =>
  {
    await assert.rejects(hold(DONE, BUSY).write(7), /the pager against sqlite3 in write\(7\)/u);
    await assert.rejects(hold(STALE, DONE).write(7), { code: 'ERR_ASSERTION' });
  });
});
