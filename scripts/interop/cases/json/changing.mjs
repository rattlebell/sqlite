import { buildCall, createFunctionCases, createLimitCases, toCall } from '../../functions.mjs';
import { elementTypes, labelA, nestJsonb, pickJsonbWord } from '../../json.mjs';
import { buildJsonTopic, over } from '../../random-calls.mjs';
import { encodeBlob, encodeText } from '../../values.mjs';
import { pickFillingWord, pickPartWord } from './building.mjs';
import { pickDamagedWord } from './damage.mjs';
import { buildDeepForms, pickJsonWord, pickPathWord } from './reading.mjs';

const placements = ['set', 'insert', 'replace', 'array_insert'];

const pickForm = (random, name) =>
{
  return `${random.pickFrom(['json', 'jsonb'])}_${name}`;
};

// A call that puts values into the JSON of word, now and then with a number of arguments that is wrong.
const pickPlacementCall = (random, encoding, word) =>
{
  const pairCount = random.pickFrom([0, 1, 1, 1, 1, 2, 2, 3, 5]);
  const pairs = Array.from({ length: pairCount }, () =>
  {
    return [pickPathWord(random, encoding), pickPartWord(random, encoding)];
  }).flat();
  const words = [word, ...pairs];

  return {
    name: pickForm(random, random.pickFrom(placements)),
    words: random.pickBelow(60) === 0 ? words.slice(1) : words,
  };
};

const pickRemovalCall = (random, encoding, word) =>
{
  const paths = Array.from({ length: random.pickFrom([0, 1, 1, 1, 2, 3]) }, () => pickPathWord(random, encoding));

  return { name: pickForm(random, 'remove'), words: random.pickBelow(100) === 0 ? [] : [word, ...paths] };
};

const pickEditCall = (random, encoding, word) =>
{
  return random.pickBelow(3) === 0
    ? pickRemovalCall(random, encoding, word)
    : pickPlacementCall(random, encoding, word);
};

const labels = ['"a"', '"a"', '"b"', 'a', "'c'", '"\\x61"', '"é"', '""', '"a b"'];

// An object, which a patch changes member by member, with labels that come again.
const writeObject = (random, depth) =>
{
  const members = Array.from({ length: random.pickBelow(6) }, () =>
  {
    const value = depth > 0 && random.pickBelow(2) === 0
      ? writeObject(random, depth - 1)
      : random.pickFrom(['null', 'null', '1', '"x"', '[1,{"a":null}]', '{}', '.5', 'true']);

    return `${random.pickFrom(labels)}:${value}`;
  });

  return `{${members.join(',')}}`;
};

const pickPatchCall = (pickWord) => (random, encoding) =>
{
  const words = [pickWord(random, encoding), pickWord(random, encoding)];

  return { name: pickForm(random, 'patch'), words: random.pickBelow(40) === 0 ? ['null', words[0]] : words };
};

const pickObjectWord = (random, encoding) =>
{
  return encodeText(writeObject(random, random.pickBelow(4)), encoding);
};

const pickAnyJsonWord = (random, encoding) =>
{
  return random.pickFrom([pickJsonWord, pickJsonbWord, pickPartWord])(random, encoding);
};

const pickAnyDamagedWord = (random, encoding) =>
{
  return random.pickFrom([pickDamagedWord, pickDamagedWord, pickJsonbWord, pickObjectWord])(random, encoding);
};

// Around each size at which the header of a payload gets another length, in containers that hold each other.
const buildSizeQuestions = (random, encoding) =>
{
  const sizes = [11, 255, 65535].flatMap((size) => Array.from({ length: 16 }, (_, i) => size - 9 + i));
  const forms = [
    { open: '', close: '', path: '' },
    { open: '[[', close: '],2]', path: '[0]' },
    { open: '{"a":{"b":', close: '},"c":1}', path: '.a.b' },
  ];

  return sizes.filter((size) => size > 5).flatMap((size) => forms.flatMap(({ open, close, path }) =>
  {
    const encode = (text) => encodeText(text, encoding);
    const json = encode(`${open}["${'x'.repeat(size - 5)}",12]${close}`);
    const [first, second, end] = ['[0]', '[1]', '[#]'].map((step) => encode(`$${path}${step}`));
    const longer = encode('y'.repeat(random.pickFrom([1, 2, 3, 12, 250, 260])));

    return [
      ['jsonb_set', json, end, 'i:5'],
      ['jsonb_set', json, second, longer, end, longer],
      ['jsonb_array_insert', json, second, longer, first, 'null'],
      ['jsonb_replace', json, second, 'null'],
      ['jsonb_replace', json, first, 'i:1'],
      ['jsonb_remove', json, second],
      ['jsonb_remove', json, first, first],
      ['jsonb_insert', json, encode(`$${path}[#].k`), longer],
    ];
  })).map(toCall).map(buildCall);
};

// Long enough for the size of every container below.
const DEEP_HEADER_LENGTH = 3;

// JSONB is read however deep it nests, and it is an error as it is written as a text or merged.
const buildDeepJsonbQuestions = (_, encoding) =>
{
  return [998, 999, 1000, 1001, 1002, 2000].flatMap((count) =>
  {
    const [arrays, objects] = [
      nestJsonb(count, elementTypes.array, Buffer.alloc(0), DEEP_HEADER_LENGTH),
      nestJsonb(count, elementTypes.object, labelA, DEEP_HEADER_LENGTH),
    ].map(encodeBlob);
    const [arrayPath, objectPath] = ['[0]', '.a'].map((step) => encodeText(`$${step.repeat(count)}`, encoding));

    return [
      ...['json_patch', 'jsonb_patch'].flatMap((name) => [
        [name, objects, objects],
        [name, encodeText('{}', encoding), objects],
        [name, objects, encodeText('{"b":1}', encoding)],
      ]),
      ...['json', 'jsonb'].flatMap((prefix) => [
        [`${prefix}_array`, arrays],
        [`${prefix}_object`, encodeText('a', encoding), objects],
        [`${prefix}_remove`, arrays, arrayPath],
        [`${prefix}_set`, objects, objectPath, 'null'],
        [`${prefix}_replace`, encodeText('[1]', encoding), encodeText('$[0]', encoding), arrays],
      ]),
    ];
  }).map(toCall).map(buildCall);
};

const buildDeepQuestions = (_, encoding) =>
{
  return buildDeepForms().flatMap(({ open, close, inner, step, count }) =>
  {
    const encode = (text) => encodeText(text, encoding);
    const word = encode(open.repeat(count) + inner + close.repeat(count));
    const path = encode(`$${step.repeat(count)}`);
    const shorter = encode(`$${step.repeat(count - 1)}`);
    const words = [word, ...[path, shorter].filter((other) => other !== encode('$'))];
    const [json, ...paths] = words;

    return [
      ...['json_remove', 'jsonb_remove'].flatMap((name) => paths.map((other) => [name, json, other])),
      ...['json_set', 'jsonb_replace', 'json_insert'].flatMap((name) =>
      {
        return paths.map((other) => [name, json, other, 'i:5']);
      }),
      // The path makes all of its containers, or all but one.
      ...['{}', '[]', '{"a":{}}', '[[]]'].map((held) => ['jsonb_set', encode(held), path, 'i:5']),
      ...['json_patch', 'jsonb_patch'].flatMap((name) => [
        [name, json, json],
        [name, encode('{}'), json],
        [name, json, encode('{"a":null}')],
      ]),
    ];
  }).map(toCall).map(buildCall);
};

const pickLimitedCalls = (random, encoding, limit) =>
{
  const encode = (text) => encodeText(text, encoding);

  return Array.from({ length: 250 }, () =>
  {
    const filling = pickFillingWord(random, encoding, limit);
    const part = pickFillingWord(random, encoding, Math.ceil(limit / 2));

    return toCall(random.pickFrom([
      [pickForm(random, 'set'), encode('[1]'), encode('$[0]'), filling],
      [pickForm(random, 'set'), encode('{"a":1}'), encode('$.b'), part, encode('$.c'), part],
      [pickForm(random, 'insert'), encode('{"a":{}}'), encode('$.a.b[0].c'), filling],
      [pickForm(random, 'array_insert'), encode('[1,2]'), encode('$[1]'), part, encode('$[#]'), part],
      // The first one is longer than the limit for a while.
      [pickForm(random, 'replace'), encode('[1,[2,3]]'), encode('$[0]'), filling, encode('$[1]'), filling],
      [pickForm(random, 'replace'), encode('[1,2]'), encode('$[0]'), filling, encode('$[0]'), 'null'],
    ]));
  });
};

export const jsonChangingCases = [
  ...createFunctionCases(82200, [
    buildJsonTopic('placement of values', 20000, over(pickJsonWord, pickPlacementCall)),
    buildJsonTopic('removal', 10000, over(pickJsonWord, pickRemovalCall)),
    buildJsonTopic('edits of JSONB', 12000, over(pickJsonbWord, pickEditCall)),
    buildJsonTopic('edits of damaged JSONB', 24000, over(pickDamagedWord, pickEditCall)),
    buildJsonTopic('patches of objects', 12000, pickPatchCall(pickObjectWord)),
    buildJsonTopic('patches of any JSON', 8000, pickPatchCall(pickAnyJsonWord)),
    buildJsonTopic('patches with damaged JSONB', 12000, pickPatchCall(pickAnyDamagedWord)),
    { name: 'JSON, edits around the sizes of a header', buildQuestions: buildSizeQuestions },
  ]),
  ...createFunctionCases(82230, [
    { name: 'JSON, edits of deep nesting', buildQuestions: buildDeepQuestions },
    { name: 'JSON, edits of deep JSONB', buildQuestions: buildDeepJsonbQuestions },
  ]),
  ...createLimitCases(82260, [{ name: 'JSON, edits around the limit on the length', buildCalls: pickLimitedCalls }]),
];
