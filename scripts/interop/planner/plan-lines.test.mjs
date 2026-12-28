import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatPlan, withFirstNumbers, withReusedSets } from './plan-lines.mjs';

describe('withReusedSets', () =>
{
  it('keeps the first lines of each set and of any other query', () =>
  {
    const plan = [
      { id: '1', parent: '0', detail: 'SCALAR SUBQUERY 1' },
      { id: '2', parent: '1', detail: 'LIST SUBQUERY 2' },
      { id: '3', parent: '2', detail: 'SCAN u' },
      { id: '4', parent: '0', detail: 'SCALAR SUBQUERY 1' },
      { id: '5', parent: '4', detail: 'LIST SUBQUERY 2' },
      { id: '6', parent: '5', detail: 'SCALAR SUBQUERY 3' },
      { id: '7', parent: '6', detail: 'SCAN v' },
      { id: '8', parent: '0', detail: 'REUSE LIST SUBQUERY 2' },
    ];

    assert.deepEqual(withReusedSets(plan).map(({ id, detail }) => `${id} ${detail}`), [
      '1 SCALAR SUBQUERY 1',
      '2 LIST SUBQUERY 2',
      '3 SCAN u',
      '4 SCALAR SUBQUERY 1',
      '5 REUSE LIST SUBQUERY 2',
      '8 REUSE LIST SUBQUERY 2',
    ]);
  });

  it('leaves out the new numbers of the queries within a set that is made for each row', () =>
  {
    const planOf = (number) => [
      { id: '1', parent: '0', detail: 'CORRELATED LIST SUBQUERY 1' },
      { id: '2', parent: '1', detail: 'SCAN (subquery-2)' },
      { id: '3', parent: '0', detail: 'CORRELATED LIST SUBQUERY 1' },
      { id: '4', parent: '3', detail: `SCAN (subquery-${number})` },
    ];

    assert.deepEqual(withReusedSets(planOf(2)), withReusedSets(planOf(3)));
    assert.deepEqual(withReusedSets(planOf(3)).at(-1), {
      id: '3',
      parent: '0',
      detail: 'REUSE CORRELATED LIST SUBQUERY 1',
    });
  });
});

describe('withFirstNumbers', () =>
{
  const planOf = (number, source) => [
    { id: '1', parent: '0', detail: 'SCALAR SUBQUERY 1' },
    { id: '2', parent: '1', detail: 'CO-ROUTINE (subquery-2)' },
    { id: '3', parent: '2', detail: 'SCAN t' },
    { id: '4', parent: '1', detail: 'SCAN (subquery-2)' },
    { id: '5', parent: '0', detail: 'SCALAR SUBQUERY 1' },
    { id: '6', parent: '5', detail: `CO-ROUTINE (subquery-${number})` },
    { id: '7', parent: '6', detail: `SCAN ${source}` },
    { id: '8', parent: '5', detail: `SCAN (subquery-${number})` },
    { id: '9', parent: '0', detail: 'SCALAR SUBQUERY 4' },
  ];

  it('gives a query for a value the numbers of its first lines', () =>
  {
    assert.deepEqual(withFirstNumbers(planOf(3, 't')), planOf(2, 't'));
  });

  it('keeps the lines of a query that is read in another way the second time', () =>
  {
    assert.deepEqual(withFirstNumbers(planOf(3, 'u')), planOf(3, 'u'));
  });

  it('takes no note of a set that is used again the second time', () =>
  {
    const planWithSet = (number) => [
      { id: '1', parent: '0', detail: 'CORRELATED SCALAR SUBQUERY 1' },
      { id: '2', parent: '1', detail: 'CO-ROUTINE (subquery-2)' },
      { id: '3', parent: '2', detail: 'LIST SUBQUERY 3' },
      { id: '4', parent: '3', detail: 'SCAN t' },
      { id: '5', parent: '0', detail: 'CORRELATED SCALAR SUBQUERY 1' },
      { id: '6', parent: '5', detail: `CO-ROUTINE (subquery-${number})` },
      { id: '7', parent: '6', detail: 'REUSE LIST SUBQUERY 3' },
    ];

    assert.deepEqual(withFirstNumbers(planWithSet(4)), planWithSet(2));
  });
});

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
