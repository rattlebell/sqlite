import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findOptionFault } from './option-faults.mjs';

const options = { renew: false, sqlite3: undefined, programs: '4', only: '' };
const fileNames = ['sqlite/a.test'];

describe('findOptionFault', () =>
{
  it('takes each option by itself', () =>
  {
    for (const given of [{}, { renew: true }, { sqlite3: '/bin/sqlite3' }, { programs: '12' }, { only: 'a.test' }])
    {
      assert.equal(findOptionFault({ ...options, ...given }, fileNames), null);
    }
  });

  it('refuses to renew the lists by a run of sqlite3', () =>
  {
    const both = { ...options, renew: true, sqlite3: '/bin/sqlite3' };

    assert.match(findOptionFault(both, fileNames), /^--renew .*--sqlite3/u);
  });

  it('refuses a count of programs that would run no file', () =>
  {
    for (const programs of ['0', 'x', '', '-1', '1.5', '2x'])
    {
      assert.match(findOptionFault({ ...options, programs: programs }, fileNames), /^--programs /u);
    }
  });

  it('refuses a selection without a file', () =>
  {
    assert.match(findOptionFault({ ...options, only: 'no such file' }, []), /^--only "no such file"/u);
  });
});
