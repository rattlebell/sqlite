import { buildCall, createFunctionCases, createLimitCases, toCall } from '../../functions.mjs';
import { pickJsonScalar } from '../../json.mjs';
import { pickPathCall, pickReadingCall, pickWholeCall, wholeFunctions } from '../../json/reading-calls.mjs';
import { buildDeepForms, encodeJson, pickDamagedText, pickJsonWord } from '../../json/words.mjs';
import { buildJsonTopic, over } from '../../random-calls.mjs';
import { encodeText, pickOperand, takeBytesAs } from '../../values.mjs';

// A value of any type, or a text that carries the subtype of JSON.
const pickSqlValue = (random, encoding) =>
{
  if (random.pickBelow(8) > 0)
  {
    return pickOperand(random, encoding);
  }

  return takeBytesAs('j', encodeText(random.pickFrom(['[1,[2]]', '{"a":[5]}', '"a"', '7', 'null']), encoding));
};

const buildDeepQuestions = (_, encoding) =>
{
  return buildDeepForms().flatMap(({ open, close, inner, step, count }) =>
  {
    const word = encodeText(open.repeat(count) + inner + close.repeat(count), encoding);
    const path = encodeText(`$${step.repeat(count)}`, encoding);
    const shorter = encodeText(`$${step.repeat(count - 1)}`, encoding);

    return [
      ...[...wholeFunctions, 'json_array_length'].map((name) => ({ name: name, words: [word] })),
      ...['json_type', 'json_extract', 'jsonb_extract', '->', '->>', 'json_array_length'].flatMap((name) => [
        { name: name, words: [word, path] },
        { name: name, words: [word, shorter] },
      ]),
      { name: 'json_extract', words: [word, shorter, encodeText('$', encoding), 'null'] },
      { name: 'json_pretty', words: [word, encodeText('', encoding)] },
      { name: 'json_error_position', words: [encodeText(open.repeat(count), encoding)] },
    ];
  }).map(buildCall);
};

// What a text is filled with up to the limit: the content of a string, or elements with their comma.
const fillings = ['a', '"', '\n', 'é', '1', '[1],', '0x1,', '.5,', 'null,', "'\t',", '1e999,', '"a",'];

const pickLimitedCalls = (random, encoding, limit) =>
{
  return Array.from({ length: 250 }, () =>
  {
    const unit = random.pickFrom(fillings);
    const width = encoding === 'UTF-8' ? Buffer.byteLength(unit) : 2 * unit.length;
    const most = Math.floor(limit / width);
    const content = unit.repeat(Math.max(0, most - random.pickBelow(random.pickFrom([10, most]))));
    const isSeries = unit.endsWith(',');
    const quoted = `"${content.replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`;
    const word = encodeText(isSeries ? `[${content}]` : quoted, encoding);
    const paths = ['$', '$[0]', '$[1]'].map((path) => encodeText(path, encoding));

    // Each gives a text or a blob, since the lengths alone are compared.
    return toCall(random.pickFrom([
      ...['json', 'jsonb', 'json_pretty'].map((whole) => [whole, word]),
      ...['json_extract', 'jsonb_extract', '->', '->>'].map((extract) => [extract, word, paths[0]]),
      ...['json_extract', 'jsonb_extract'].map((extract) => [extract, word, ...paths]),
    ]));
  });
};

const pickScalarWord = (random, encoding) =>
{
  return encodeJson(random, encoding, pickJsonScalar(random));
};

export const jsonReadingCases = [
  ...createFunctionCases(82000, [
    buildJsonTopic('texts', 12000, over(pickJsonWord, pickWholeCall)),
    buildJsonTopic('numbers and strings', 12000, over(pickScalarWord, pickReadingCall)),
    buildJsonTopic('paths', 16000, over(pickJsonWord, pickPathCall)),
    buildJsonTopic('texts with damaged characters', 8000, over(pickDamagedText, pickReadingCall)),
    buildJsonTopic('values of SQL', 6000, over(pickSqlValue, pickReadingCall)),
    { name: 'JSON, deep nesting', buildQuestions: buildDeepQuestions },
  ]),
  ...createLimitCases(82040, [{ name: 'JSON around the limit on the length', buildCalls: pickLimitedCalls }]),
];
