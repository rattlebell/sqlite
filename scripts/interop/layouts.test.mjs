import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withAutoVacuumModes } from './layouts.mjs';

describe('withAutoVacuumModes', () =>
{
  it('gives every topic in one mode before the next mode', () =>
  {
    assert.deepEqual(withAutoVacuumModes([{ name: 'rows', setup: [] }, { name: 'views', setup: [] }]), [
      { name: 'rows, auto_vacuum none', setup: [], autoVacuum: 'none' },
      { name: 'views, auto_vacuum none', setup: [], autoVacuum: 'none' },
      { name: 'rows, auto_vacuum full', setup: [], autoVacuum: 'full' },
      { name: 'views, auto_vacuum full', setup: [], autoVacuum: 'full' },
      { name: 'rows, auto_vacuum incremental', setup: [], autoVacuum: 'incremental' },
      { name: 'views, auto_vacuum incremental', setup: [], autoVacuum: 'incremental' },
    ]);
  });
});
