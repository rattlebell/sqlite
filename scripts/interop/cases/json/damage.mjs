import { buildCall, createFunctionCases } from '../../functions.mjs';
import { firstBytes, pickJsonbWord } from '../../json.mjs';
import { pickReadingCall } from '../../json/reading-calls.mjs';
import { pickDamagedWord } from '../../json/words.mjs';
import { buildJsonTopic, over } from '../../random-calls.mjs';
import { encodeText } from '../../values.mjs';

// Every blob of one byte, and each first byte with some bytes behind it that could be a payload.
const buildShortQuestions = (_, encoding) =>
{
  const payloads = ['', '00', '31', '1331', '133113', '6162', '5b5d', '000000', '00000001', '000000000000000131'];
  const paths = ['$', '$[0]', '$.a'].map((path) => encodeText(path, encoding));
  const words = firstBytes.flatMap((first) => payloads.map((payload) => `b:${first}${payload}`));

  const names = ['json', 'json_pretty', 'json_error_position', 'json_valid', 'json_type'];

  return words.flatMap((word) => [
    ...names.map((name) => ({ name: name, words: [word] })),
    ...['i:4', 'i:8'].map((flags) => ({ name: 'json_valid', words: [word, flags] })),
    ...paths.map((path) => ({ name: 'json_extract', words: [word, path] })),
  ]).map(buildCall);
};

export const jsonDamageCases = createFunctionCases(82100, [
  buildJsonTopic('JSONB in every form', 12000, over(pickJsonbWord, pickReadingCall)),
  buildJsonTopic('damaged JSONB', 24000, over(pickDamagedWord, pickReadingCall)),
  { name: 'JSON, short blobs', buildQuestions: buildShortQuestions },
]);
