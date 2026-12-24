import { buildCall } from '../../functions.mjs';

// The topics of random calls over JSON. pickCall gets random numbers and the encoding, and gives a call as buildCall
// takes it.

const outerNames = ['json', 'jsonb', 'json_quote', 'json_array', 'jsonb_array', 'json_array_length', 'json_type'];

// The value or the subtype of the call, or the value of another function of JSON around it.
const pickQuestionOver = (random, call) =>
{
  const outerName = random.pickFrom([
    ...[() => undefined, () => undefined, () => undefined],
    () => 'subtype',
    () => random.pickFrom(outerNames),
  ])();

  return buildCall({ ...call, outerName: outerName });
};

// Asks over count calls.
export const buildJsonTopic = (name, count, pickCall) =>
{
  return {
    name: `JSON, ${name}`,
    buildQuestions: (random, encoding) =>
    {
      return Array.from({ length: count }, () => pickQuestionOver(random, pickCall(random, encoding)));
    },
  };
};

// The pickCall of a topic whose calls each take a word that pickWord gives.
export const over = (pickWord, pickCall) => (random, encoding) =>
{
  return pickCall(random, encoding, pickWord(random, encoding));
};
