import { buildCall, createFunctionCases, createLimitCases } from '../../functions.mjs';
import { encodeBlob, encodeText } from '../../values.mjs';
import { pickFillingWord, pickJsonbWord, pickPartWord, pickQuestionOver } from './building.mjs';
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

const buildQuestions = (count, pickWord, pickCall) => (random, encoding) =>
{
  return Array.from({ length: count }, () =>
  {
    return pickQuestionOver(random, pickCall(random, encoding, pickWord(random, encoding)));
  });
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

// Both of its arguments are picked alike.
const pickPatchCall = (pickWord) => (random, encoding, word) =>
{
  const words = [word, pickWord(random, encoding)];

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
    const calls = [
      ['jsonb_set', json, end, 'i:5'],
      ['jsonb_set', json, second, longer, end, longer],
      ['jsonb_array_insert', json, second, longer, first, 'null'],
      ['jsonb_replace', json, second, 'null'],
      ['jsonb_replace', json, first, 'i:1'],
      ['jsonb_remove', json, second],
      ['jsonb_remove', json, first, first],
      ['jsonb_insert', json, encode(`$${path}[#].k`), longer],
    ];

    return calls.map(([name, ...words]) => buildCall({ name: name, words: words }));
  }));
};

// The number 1 in count containers, each the prefix with what it holds behind it.
const buildDeepJsonb = (count, code, prefix) =>
{
  return Array.from({ length: count }).reduce((held) =>
  {
    const size = prefix.length + held.length;
    const header = Buffer.from([0xd0 | code, size >> 8, size & 0xff]);

    return Buffer.concat([header, prefix, held]);
  }, Buffer.from('1331', 'hex'));
};

// JSONB is read however deep it nests, and it is an error as it is written as a text or merged.
const buildDeepJsonbQuestions = (_, encoding) =>
{
  return [998, 999, 1000, 1001, 1002, 2000].flatMap((count) =>
  {
    const [arrays, objects] = [
      buildDeepJsonb(count, 11, Buffer.alloc(0)),
      buildDeepJsonb(count, 12, Buffer.from('1761', 'hex')),
    ].map(encodeBlob);
    const [arrayPath, objectPath] = ['[0]', '.a'].map((step) => encodeText(`$${step.repeat(count)}`, encoding));
    const words = [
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

    return words.map(([name, ...others]) => buildCall({ name: name, words: others }));
  });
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
    ].map(([name, ...others]) => buildCall({ name: name, words: others }));
  });
};

const pickLimitedCalls = (random, encoding, limit) =>
{
  const encode = (text) => encodeText(text, encoding);

  return Array.from({ length: 250 }, () =>
  {
    const filling = pickFillingWord(random, encoding, limit);
    const part = pickFillingWord(random, encoding, Math.ceil(limit / 2));
    const [name, ...words] = random.pickFrom([
      [pickForm(random, 'set'), encode('[1]'), encode('$[0]'), filling],
      [pickForm(random, 'set'), encode('{"a":1}'), encode('$.b'), part, encode('$.c'), part],
      [pickForm(random, 'insert'), encode('{"a":{}}'), encode('$.a.b[0].c'), filling],
      [pickForm(random, 'array_insert'), encode('[1,2]'), encode('$[1]'), part, encode('$[#]'), part],
      // The first one is longer than the limit for a while.
      [pickForm(random, 'replace'), encode('[1,[2,3]]'), encode('$[0]'), filling, encode('$[1]'), filling],
      [pickForm(random, 'replace'), encode('[1,2]'), encode('$[0]'), filling, encode('$[0]'), 'null'],
    ]);

    return { name: name, words: words };
  });
};

const buildTopic = (name, count, pickWord, pickCall) =>
{
  return { name: `JSON, ${name}`, buildQuestions: buildQuestions(count, pickWord, pickCall) };
};

export const jsonChangingCases = [
  ...createFunctionCases(82200, [
    buildTopic('placement of values', 20000, pickJsonWord, pickPlacementCall),
    buildTopic('removal', 10000, pickJsonWord, pickRemovalCall),
    buildTopic('edits of JSONB', 12000, pickJsonbWord, pickEditCall),
    buildTopic('edits of damaged JSONB', 24000, pickDamagedWord, pickEditCall),
    buildTopic('patches of objects', 12000, pickObjectWord, pickPatchCall(pickObjectWord)),
    buildTopic('patches of any JSON', 8000, pickAnyJsonWord, pickPatchCall(pickAnyJsonWord)),
    buildTopic('patches with damaged JSONB', 12000, pickAnyDamagedWord, pickPatchCall(pickAnyDamagedWord)),
    { name: 'JSON, edits around the sizes of a header', buildQuestions: buildSizeQuestions },
  ]),
  ...createFunctionCases(82230, [
    { name: 'JSON, edits of deep nesting', buildQuestions: buildDeepQuestions },
    { name: 'JSON, edits of deep JSONB', buildQuestions: buildDeepJsonbQuestions },
  ]),
  ...createLimitCases(82260, [{ name: 'JSON, edits around the limit on the length', buildCalls: pickLimitedCalls }]),
];
