import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseLoggedCode, parseRefusalCode } from './logged-codes.mjs';

const ofTable = "(1555) statement aborts at 10: UNIQUE constraint failed: t_content.id; [INSERT INTO 't_content']\n";
const warning = '(28) double-quoted string literal: "a"\n';

describe('parseRefusalCode', () =>
{
  const cases = [
    { name: 'the code of the refusal', log: '(1) no such table: a in "SELECT * FROM a"\n', code: '1' },
    {
      name: 'the code behind a statement that failed',
      log: `${ofTable}(26) file is no\ndatabase in "SELECT 1"\n`,
      code: '26',
    },
    { name: 'the code behind a warning', log: `${warning}(1) b in "SELECT"\n`, code: '1' },
    { name: 'no code where a warning stands alone', log: warning, code: null },
  ];

  for (const { name, log, code } of cases)
  {
    it(`finds ${name}`, () =>
    {
      assert.equal(parseRefusalCode(log), code);
    });
  }
});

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
