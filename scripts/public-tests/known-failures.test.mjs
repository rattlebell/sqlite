import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findFailingPackage } from './failing-package.mjs';
import { compareWithKnown, formatKnownFailures, parseKnownFailures, renewKnownFailures } from './known-failures.mjs';

const buildEntry = (place, packageName = 'sqlite') =>
{
  return { place: place, packageName: packageName, fault: 'gives other rows' };
};

describe('parseKnownFailures', () =>
{
  it('reads what formatKnownFailures writes, which sorts by the file and the line', () =>
  {
    const written = formatKnownFailures(['b.test:1', 'a.test:10', 'a.test:9'].map((place) => buildEntry(place)));

    assert.equal(written, 'a.test:9 gives other rows\na.test:10 gives other rows\nb.test:1 gives other rows\n');
    assert.deepEqual(
      parseKnownFailures('sqlite', written),
      ['a.test:9', 'a.test:10', 'b.test:1'].map((place) => buildEntry(place)),
    );
  });

  it('refuses a line without a place or a fault', () =>
  {
    assert.throws(() => parseKnownFailures('sqlite', 'a.test:1\n'), /the known failures of sqlite have a line/u);
  });
});

describe('compareWithKnown', () =>
{
  it('finds new failures and entries that pass, and says nothing of a file that did not run', () =>
  {
    const known = ['a.test:1', 'a.test:2', 'long.test:1'].map((place) => buildEntry(place));
    const failures = [{ place: 'a.test:1' }, { place: 'a.test:3' }];

    assert.deepEqual(compareWithKnown(known, failures, new Set(['a.test'])), {
      unknown: [{ place: 'a.test:3' }],
      mended: [buildEntry('a.test:2')],
    });
  });
});

describe('renewKnownFailures', () =>
{
  it('keeps the package of an entry and the entries of other files, and shortens a fault', () =>
  {
    const known = [buildEntry('a.test:1', 'sqlite_btree'), buildEntry('a.test:2'), buildEntry('long.test:1')];
    const failures = [
      { place: 'a.test:1', fault: 'fails: a\n b', sql: 'SELECT 1' },
      { place: 'a.test:3', fault: 'x'.repeat(200), sql: 'SELECT 1' },
    ];

    assert.deepEqual(renewKnownFailures(known, failures, new Set(['a.test']), () => 'sqlite_planner'), [
      buildEntry('long.test:1'),
      { place: 'a.test:1', packageName: 'sqlite_btree', fault: 'fails: a b' },
      { place: 'a.test:3', packageName: 'sqlite_planner', fault: `${'x'.repeat(100)}...` },
    ]);
  });
});

describe('findFailingPackage', () =>
{
  it('goes by the fault first, then by the statement', () =>
  {
    const find = (fault, sql) => findFailingPackage({ fault: fault, sql: sql });

    assert.equal(find('fails: no such module: fts5', 'CREATE VIRTUAL TABLE t USING fts5(a)'), 'sqlite');
    assert.equal(find('gives other rows', 'SELECT json_array(1)'), 'sqlite_json');
    assert.equal(find('gives other rows', 'SELECT 1'), 'sqlite_planner');
  });
});
