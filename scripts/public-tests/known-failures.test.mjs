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

const buildOutcome = (failures, passedOverPlaces = []) =>
{
  return { name: 'a.test', failures: failures, passedOverPlaces: passedOverPlaces };
};

describe('compareWithKnown', () =>
{
  it('finds new failures and entries that pass, and says nothing of a file that did not run', () =>
  {
    const known = ['a.test:1', 'a.test:2', 'long.test:1'].map((place) => buildEntry(place));
    const outcome = buildOutcome([{ place: 'a.test:1' }, { place: 'a.test:3' }]);

    assert.deepEqual(compareWithKnown(known, [outcome]), {
      unknown: [{ place: 'a.test:3' }],
      mended: [buildEntry('a.test:2')],
    });
  });

  it('says nothing of an entry whose record was passed over, and finds one whose record is gone', () =>
  {
    const known = ['a.test:5', 'a.test:900'].map((place) => buildEntry(place));

    assert.deepEqual(compareWithKnown(known, [buildOutcome([], ['a.test:5', 'a.test:6'])]), {
      unknown: [],
      mended: [buildEntry('a.test:900')],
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

    assert.deepEqual(renewKnownFailures(known, [buildOutcome(failures)], () => 'sqlite_planner'), [
      buildEntry('long.test:1'),
      { place: 'a.test:1', packageName: 'sqlite_btree', fault: 'fails: a b' },
      { place: 'a.test:3', packageName: 'sqlite_planner', fault: `${'x'.repeat(100)}...` },
    ]);
  });

  it('keeps an entry whose record was passed over, and drops one whose record is gone', () =>
  {
    const known = ['a.test:5', 'a.test:7', 'a.test:900'].map((place) => buildEntry(place));
    const outcome = buildOutcome([{ place: 'a.test:5', fault: 'fails: a' }], ['a.test:5', 'a.test:7']);

    assert.deepEqual(renewKnownFailures(known, [outcome], () => 'sqlite_planner'), [
      { ...buildEntry('a.test:5'), fault: 'fails: a' },
      buildEntry('a.test:7'),
    ]);
  });
});

describe('findFailingPackage', () =>
{
  it('goes by the fault first, then by the statement', () =>
  {
    const find = (fault, sql) => findFailingPackage({ fault: fault, sql: sql });

    assert.equal(find('fails: no such module: fts5', 'CREATE VIRTUAL TABLE t USING fts5(a)'), 'sqlite');
    assert.equal(find('connection gave no answer in 20 seconds', 'SELECT 1'), 'sqlite');
    assert.equal(find('connection ended before its answer', 'SELECT json_array(1)'), 'sqlite');
    assert.equal(find('gives other rows', 'SELECT json_array(1)'), 'sqlite_json');
    assert.equal(find('gives other rows', 'SELECT 1'), 'sqlite_planner');
  });
});
