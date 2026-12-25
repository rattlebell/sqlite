import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatOutcome, formatTotals } from './report.mjs';

const outcome = {
  name: 'sqlite/a.test',
  passed: 3,
  unsupported: 1,
  leftOut: new Map([['compares a plan', 1], ['needs a run of Tcl', 2]]),
  failures: [{ place: 'sqlite/a.test:1' }, { place: 'sqlite/a.test:2' }],
};

describe('formatOutcome', () =>
{
  it('counts what a file came to', () =>
  {
    assert.equal(
      formatOutcome(outcome, 1234),
      'sqlite/a.test: 3 passed, 2 failed, 1 unsupported, 3 left out (1.2 s)',
    );
  });
});

describe('formatTotals', () =>
{
  it('adds up the files of each format, with the failures by package and the rest by reason', () =>
  {
    const known = [{ place: 'sqlite/a.test:1', packageName: 'sqlite_json' }];
    const other = { ...outcome, name: 'sqllogictest/b.test', leftOut: new Map(), failures: [] };

    assert.equal(formatTotals([outcome, other, { ...outcome, failures: [] }], known), [
      'sqlite, 2 files:', '  6 passed', '  2 unsupported', '  2 failed', '    1 sqlite_json', '    1 not on the list',
      '  6 left out', '    4 needs a run of Tcl', '    2 compares a plan',
      'sqllogictest, 1 files:', '  3 passed', '  1 unsupported', '  0 failed', '  0 left out',
    ].join('\n'));
  });
});
