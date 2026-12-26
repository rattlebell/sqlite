import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatMachine, formatTable } from './report.mjs';

describe('formatTable', () =>
{
  it('gives the medians, their ratio, and the spread of each side', () =>
  {
    const results = [
      { title: 'Sort', portTimes: [90, 100, 110], sqliteTimes: [8, 8, 8] },
      { title: 'Join two', portTimes: [2, 2, 2], sqliteTimes: [4, 4, 4] },
    ];

    assert.equal(
      formatTable(results),
      [
        '| What     | This package | SQLite | Ratio |    Spread |',
        '| -------- | -----------: | -----: | ----: | --------: |',
        '| Sort     |       100 ms | 8.0 ms |  12.5 | 10 %, 0 % |',
        '| Join two |       2.0 ms | 4.0 ms |   0.5 |  0 %, 0 % |',
      ].join('\n'),
    );
  });
});

describe('formatMachine', () =>
{
  it('names the day, the machine, and every version', () =>
  {
    const machine = {
      date: new Date('2026-03-04T23:00:00Z'),
      processor: 'A Processor',
      coreCount: 8,
      packageVersion: '0.1.0',
      rattle: 'rattle-foundation@0.1.0-preview.3',
      sqliteVersion: '3.55.0',
      nodeVersion: '24.15.0',
    };

    assert.equal(
      formatMachine(machine),
      'Measured on 2026-03-04 on A Processor, 8 cores:\n' +
        'version 0.1.0 of this package, built by `rattle-foundation@0.1.0-preview.3` with `-O3`,\n' +
        'against SQLite 3.55.0 in Node 24.15.0.',
    );
  });
});
