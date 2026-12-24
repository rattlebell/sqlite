import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatPlan } from './plan-lines.mjs';

describe('formatPlan', () =>
{
  it('gives the same lines for other numbers of the same nesting', () =>
  {
    const sqlitePlan = [
      { id: '4', parent: '0', detail: 'CO-ROUTINE (subquery-5)' },
      { id: '9', parent: '4', detail: 'SCAN t' },
      { id: '20', parent: '0', detail: 'SCAN (subquery-5)' },
      { id: '31', parent: '0', detail: 'CORRELATED SCALAR SUBQUERY 2' },
    ];
    const packagePlan = [
      { id: '1', parent: '0', detail: 'CO-ROUTINE (subquery-1)' },
      { id: '2', parent: '1', detail: 'SCAN t' },
      { id: '3', parent: '0', detail: 'SCAN (subquery-1)' },
      { id: '4', parent: '0', detail: 'CORRELATED SCALAR SUBQUERY 7' },
    ];

    assert.deepEqual(formatPlan(sqlitePlan), [
      'CO-ROUTINE (subquery-1)',
      '  SCAN t',
      'SCAN (subquery-1)',
      'CORRELATED SCALAR SUBQUERY 2',
    ]);
    assert.deepEqual(formatPlan(packagePlan), formatPlan(sqlitePlan));
  });

  it('tells another nesting and another query apart', () =>
  {
    const lines = (parent, number) => formatPlan([
      { id: '1', parent: '0', detail: 'MATERIALIZE (join-4)' },
      { id: '2', parent: parent, detail: `SCAN (join-${number})` },
    ]);

    assert.notDeepEqual(lines('0', 4), lines('1', 4));
    assert.notDeepEqual(lines('0', 4), lines('0', 5));
  });

  it('refuses a line whose parent is not there', () =>
  {
    assert.throws(() => formatPlan([{ id: '1', parent: '7', detail: 'SCAN t' }]), /belongs to 7/u);
  });
});
