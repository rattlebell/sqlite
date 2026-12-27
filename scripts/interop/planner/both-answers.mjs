import assert from 'node:assert/strict';

import { createTopicCases } from '../topics.mjs';
import { askPackage, askSqlite, openSession, startDatabase } from './sessions.mjs';

const toAnswer = ({ rows, failure }) => (failure === null ? rows : failure.message);

// Cases for topics in which sqlite3 and the package are known to answer differently, each { name, statements,
// sqliteAnswer, packageAnswer }. An answer is the rows, or the message of the failure. commandSet is that of
// openSession, and prepare gets each session once its database stands.
export const createBothAnswersCases = ({ subject, commandSet, setup, topics, prepare = async () => {} }) =>
{
  const checkTopic = async (bench, { statements, sqliteAnswer, packageAnswer }, { encoding }) =>
  {
    const session = await openSession(bench, commandSet);
    await startDatabase(session, { encoding: encoding, setup: setup });
    await prepare(session);

    for (const statement of statements)
    {
      assert.deepEqual(toAnswer(await askSqlite(session, statement)), sqliteAnswer, `sqlite3: ${statement}`);
      assert.deepEqual(toAnswer(await askPackage(session, statement)), packageAnswer, `the package: ${statement}`);
    }
  };

  return createTopicCases({ subject: subject, firstSeed: 0, topics: topics, check: checkTopic });
};
