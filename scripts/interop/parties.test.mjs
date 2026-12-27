import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BUSY, createHeldParty, createSideCases, DONE, STALE } from './parties.mjs';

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

describe('createSideCases', () =>
{
  it('makes a case of each check for either side, which hands on the holder first', async () =>
  {
    const cases = createSideCases({
      subject: 'locks',
      packageParty: 'the pager',
      mode: ' in WAL mode',
      checks: { reads: 'check read', writes: 'check write' },
      run: async (bench, check, toHolderFirst) => [bench, check, ...toHolderFirst(['the pager', 'sqlite3'])],
    });

    const ran = await Promise.all(cases.map(async ({ name, run }) => [name, ...await run('bench')]));

    assert.deepEqual(ran, [
      ['locks: the pager reads beside sqlite3 in WAL mode', 'bench', 'check read', 'the pager', 'sqlite3'],
      ['locks: sqlite3 reads beside the pager in WAL mode', 'bench', 'check read', 'sqlite3', 'the pager'],
      ['locks: the pager writes beside sqlite3 in WAL mode', 'bench', 'check write', 'the pager', 'sqlite3'],
      ['locks: sqlite3 writes beside the pager in WAL mode', 'bench', 'check write', 'sqlite3', 'the pager'],
    ]);
  });
});
