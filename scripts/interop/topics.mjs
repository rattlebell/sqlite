import { encodings } from './layouts.mjs';
import { createRandom } from './random.mjs';

// A case for each topic in each encoding. check gets the bench, the topic, and { encoding, random }, and throws where
// an answer is not what it has to be. The place of a topic is part of its seed, which the steps of the case name.
export const createTopicCases = ({ subject, firstSeed, topics, check }) =>
{
  return encodings.flatMap((encoding, i) =>
    topics.map((topic, j) => ({
      name: `${subject}: ${topic.name}, ${encoding}`,
      run: async (bench) =>
      {
        const seed = firstSeed + 10 * i + j;
        bench.steps.push(`seed ${seed}`);
        await check(bench, topic, { encoding: encoding, random: createRandom(seed) });
      },
    })),
  );
};

// A case for each seed, which its name holds. check gets the bench and { seed, random }.
export const createSeedCases = (name, seeds, check) =>
{
  return seeds.map((seed) => ({
    name: `${name}, seed ${seed}`,
    run: (bench) => check(bench, { seed: seed, random: createRandom(seed) }),
  }));
};
