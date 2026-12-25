import { expectNoDifferences } from '../../differences.mjs';
import { buildChanges, buildTable, contentKinds, TABLE } from '../../fts5/changes.mjs';
import { createCommandWriter } from '../../fts5/commands.mjs';
import { findPartsDifferences, keepChanges, openSearchSession } from '../../fts5/sessions.mjs';
import { createTopicCases } from '../../topics.mjs';

// Random changes of random tables on both sides. The rows of the shadow tables have to be the same to the byte, also
// after each side went on in the file that the other one wrote.

const details = ['full', 'column', 'none'];
const STATEMENTS_PER_PART = 30;
const integrityCheck = createCommandWriter(TABLE)('integrity-check');

const compareTable = async (bench, { random, encoding, kind, detail }) =>
{
  const table = buildTable(random, kind, detail);
  bench.restartSteps(`${kind.name}, detail=${detail}`);
  const session = await openSearchSession(bench, { encoding: encoding, setup: table.setup });
  const buildPart = () => [...buildChanges(random, table, STATEMENTS_PER_PART), integrityCheck];
  const differences = await findPartsDifferences(session, {
    tables: [TABLE],
    parts: [buildPart(), buildPart()],
    ...(table.deletesWithoutText ? { toComparedCounters: keepChanges } : {}),
  });

  return differences.slice(0, 1).map((difference) => `${table.setup.join(';\n')}\nand later\n${difference}`);
};

export const fts5ChangeCases = createTopicCases({
  subject: 'fts5: random changes',
  firstSeed: 90000,
  topics: contentKinds,
  check: async (bench, kind, { encoding, random }) =>
  {
    const differences = [];

    for (const detail of details)
    {
      differences.push(...(await compareTable(bench, { random: random, encoding: encoding, kind: kind, detail: detail })));
    }

    expectNoDifferences(differences);
  },
});
