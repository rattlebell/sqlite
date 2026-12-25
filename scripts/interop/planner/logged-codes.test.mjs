import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseLoggedCode } from './logged-codes.mjs';

const ofTable = "(1555) statement aborts at 10: UNIQUE constraint failed: t_content.id; [INSERT INTO 't_content']\n";

describe('parseLoggedCode', () =>
{
  const cases = [
    { name: 'the code of the statement', log: '(2067) statement aborts at 7: UNIQUE; [INSERT]\n', code: '2067' },
    { name: 'the code of the last statement', log: `${ofTable}(20) statement aborts at 14: x; [INSERT]\n`, code: '20' },
    {
      name: 'the extended code of a statement that a virtual table ran',
      log: `${ofTable}(19) statement aborts at 6: constraint failed; [INSERT]\n`,
      code: '1555',
    },
    { name: 'no code where nothing was logged', log: '', code: null },
  ];

  for (const { name, log, code } of cases)
  {
    it(`finds ${name}`, () =>
    {
      assert.equal(parseLoggedCode(log, 'failed'), code);
    });
  }

  it('finds no code for foreign keys that were checked behind the entry', () =>
  {
    const message = 'FOREIGN KEY constraint failed';

    assert.equal(parseLoggedCode('(1299) statement aborts at 7: NOT NULL; [INSERT]\n', message), null);
    assert.equal(parseLoggedCode(`(787) statement aborts at 7: ${message}; [INSERT]\n`, message), '787');
  });
});
