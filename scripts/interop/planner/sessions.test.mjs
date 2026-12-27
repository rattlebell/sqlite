import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { startDatabase } from './sessions.mjs';

describe('startDatabase', () =>
{
  // Programs that take every command.
  const createSession = () =>
  {
    const asked = [];
    const createProgram = (name, answer) => ({
      name: name,
      ask: async (command) =>
      {
        asked.push(command);

        return command.startsWith('.filectrl') ? '0' : answer;
      },
    });

    return {
      asked: asked,
      session: {
        bench: { copyDatabase: async () => {} },
        sqlite: createProgram('sqlite3', ''),
        packageProgram: createProgram('planner', 'ok'),
      },
    };
  };

  const refused = [
    ['PRAGMA foreign_keys = ON'],
    ['CREATE TABLE t(a)', '  pragma main.recursive_triggers(1)'],
    ['CREATE TABLE t(a); PRAGMA ignore_check_constraints = 1'],
  ];

  for (const setup of refused)
  {
    it(`refuses a setup with a pragma of the connection: ${setup.join('; ')}`, async () =>
    {
      const { asked, session } = createSession();
      await assert.rejects(startDatabase(session, { setup: setup }), /belong into the statements/u);
      assert.deepEqual(asked, []);
    });
  }

  it('takes the pragmas that the file keeps, and the word in a value', async () =>
  {
    const { asked, session } = createSession();
    const setup = ['PRAGMA user_version = 5', 'PRAGMA main.Application_id = 7', "INSERT INTO t VALUES ('PRAGMA x')"];
    await startDatabase(session, { setup: setup });
    assert.ok(asked.some((command) => command.includes(setup.join(';\n'))));
  });
});
