import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from '../random.mjs';
import { buildCreation } from './creations.mjs';

const buildMany = (tables) =>
{
  const random = createRandom(1);

  return Array.from({ length: 400 }, () => buildCreation(random, tables).join(' '));
};

describe('buildCreation', () =>
{
  const near = { database: 'main', type: 'table', name: 'near', columns: ['a', 'b c'] };
  const far = { database: 'aux', type: 'table', name: 'far', columns: ['z'] };

  it('makes objects of every type', () =>
  {
    const statements = buildMany([near]);

    for (const pattern of [
      /^CREATE (?:TEMP )?TABLE /u,
      /^CREATE (?:UNIQUE )?INDEX /u,
      /^CREATE (?:TEMP )?VIEW /u,
      /^CREATE (?:TEMP )?TRIGGER /u,
    ])
    {
      assert.ok(statements.some((statement) => pattern.test(statement)), String(pattern));
    }
  });

  it('names tables of another database in the temporary one alone', () =>
  {
    const statements = buildMany([near, far]).filter((statement) => /^CREATE (?:VIEW|TRIGGER) main /u.test(statement));

    assert.ok(statements.length > 0);
    assert.ok(statements.every((statement) => !/\bfar\b/u.test(statement)));
  });

  it('ends each statement of a trigger with a semicolon', () =>
  {
    const triggers = buildMany([near]).filter((statement) => statement.includes(' TRIGGER '));

    assert.ok(triggers.every((statement) => / BEGIN .* ; END$/u.test(statement)));
  });
});
