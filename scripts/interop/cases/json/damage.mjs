import { buildCall, createFunctionCases } from '../../functions.mjs';
import { buildJsonb, damageJsonb } from '../../json.mjs';
import { encodeText } from '../../values.mjs';
import { buildJsonQuestions, pickReadingCall } from './reading.mjs';

const toBlobWord = (bytes) =>
{
  return `b:${bytes.toString('hex')}`;
};

const pickDamagedWord = (random) =>
{
  const damaged = damageJsonb(random, buildJsonb(random));

  return toBlobWord(damaged.length > 0 && random.pickBelow(3) === 0 ? damageJsonb(random, damaged) : damaged);
};

// Every blob of one byte, and each first byte with some bytes behind it that could be a payload.
const buildShortQuestions = (_, encoding) =>
{
  const payloads = ['', '00', '31', '1331', '133113', '6162', '5b5d', '000000', '00000001', '000000000000000131'];
  const paths = ['$', '$[0]', '$.a'].map((path) => encodeText(path, encoding));
  const words = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0')).flatMap((first) =>
  {
    return payloads.map((payload) => `b:${first}${payload}`);
  });

  return words.flatMap((word) => [
    ...['json', 'json_error_position', 'json_valid', 'json_type'].map((name) => ({ name: name, words: [word] })),
    ...['i:4', 'i:8'].map((flags) => ({ name: 'json_valid', words: [word, flags] })),
    ...paths.map((path) => ({ name: 'json_extract', words: [word, path] })),
  ]).map(buildCall);
};

export const jsonDamageCases = createFunctionCases(82100, [
  {
    name: 'JSON, JSONB in every form',
    buildQuestions: buildJsonQuestions(12000, (random) => toBlobWord(buildJsonb(random)), pickReadingCall),
  },
  {
    name: 'JSON, damaged JSONB',
    buildQuestions: buildJsonQuestions(24000, pickDamagedWord, pickReadingCall),
  },
  { name: 'JSON, short blobs', buildQuestions: buildShortQuestions },
]);
