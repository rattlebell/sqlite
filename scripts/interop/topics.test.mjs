import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from './random.mjs';
import { createSeedCases, createTopicCases } from './topics.mjs';

describe('createTopicCases', () =>
{
  it('gives each topic in each encoding a name and a seed of its own, which it notes', async () =>
  {
    const checked = [];
    const cases = createTopicCases({
      subject: 'functions',
      firstSeed: 200,
      topics: [{ name: 'count' }, { name: 'sum' }],
      check: async (_, topic, { encoding, random }) =>
      {
        checked.push([topic.name, encoding, random.pickBelow(1000)]);
      },
    });
    const bench = { steps: [] };

    for (const topicCase of cases)
    {
      await topicCase.run(bench);
    }

    assert.deepEqual(cases.map(({ name }) => name), [
      ...['functions: count, UTF-8', 'functions: sum, UTF-8', 'functions: count, UTF-16le'],
      ...['functions: sum, UTF-16le', 'functions: count, UTF-16be', 'functions: sum, UTF-16be'],
    ]);
    assert.deepEqual(bench.steps, [200, 201, 210, 211, 220, 221].map((seed) => `seed ${seed}`));
    assert.deepEqual(checked.slice(0, 3), [
      ['count', 'UTF-8', createRandom(200).pickBelow(1000)],
      ['sum', 'UTF-8', createRandom(201).pickBelow(1000)],
      ['count', 'UTF-16le', createRandom(210).pickBelow(1000)],
    ]);
  });

  it('fails where the check does', async () =>
  {
    const [firstCase] = createTopicCases({
      subject: 'functions',
      firstSeed: 0,
      topics: [{ name: 'count' }],
      check: async () =>
      {
        throw new Error('2 answers differ');
      },
    });

    await assert.rejects(firstCase.run({ steps: [] }), { message: '2 answers differ' });
  });
});

describe('createSeedCases', () =>
{
  it('names each case by its seed and gives the check the numbers of it', async () =>
  {
    const cases = createSeedCases('changes', [0, 7], async (bench, { seed, random }) =>
    {
      bench.push([seed, random.pickBelow(1000)]);
    });
    const bench = [];

    for (const seedCase of cases)
    {
      await seedCase.run(bench);
    }

    assert.deepEqual(cases.map(({ name }) => name), ['changes, seed 0', 'changes, seed 7']);
    assert.deepEqual(bench, [0, 7].map((seed) => [seed, createRandom(seed).pickBelow(1000)]));
  });
});
