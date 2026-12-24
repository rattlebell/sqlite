import { buildColumnCalls, createFunctionCases, toCall } from '../../functions.mjs';
import { encodeText, takeBytesAs } from '../../values.mjs';

// Calls that share a statement, which keeps the texts it parsed last with their JSONB, and the text of an edit with the
// JSONB it was written from. So the JSONB of the text 16 is that of 16, or of 0x10 or 0X10 behind an edit of one of
// them. JsonCache in json.c, and packages/sqlite_json/src/cache.rt.

// Few numbers, so that equal texts meet, of which an edit writes each in base 10.
const decimalTexts = ['16', '[16]'];
const hexadecimalTexts = ['0x10', '0X10', '[0x10]', '[0X10]'];

// An edit that changes nothing, since no value here is an object.
const edits = ['json_set', 'json_insert', 'json_replace'];

const pickValueWord = (random, encoding) =>
{
  const words = [...decimalTexts, ...hexadecimalTexts].map((text) => encodeText(text, encoding));

  return random.pickFrom([...words, ...words.map((word) => takeBytesAs('b', word)), 'i:16']);
};

// SQLite knows the answer of an edit again by its address, and in UTF-16 it copies the answer, which then finds the
// equal text used least recently. sqlite_json gives it that of the edit there too, so only UTF-8 asks for this form.
const canAskOnEdit = (encoding) =>
{
  return encoding === 'UTF-8';
};

// The text has a number in base 16, since SQLite keeps only such a short text of an edit.
const buildCallOnEdit = (edit, text, encoding) =>
{
  const call = toCall([edit, encodeText(text, encoding), encodeText('$.a', encoding), 'i:1']);

  return { ...call, outerName: 'jsonb' };
};

const pickColumnCall = (random, encoding) =>
{
  const word = pickValueWord(random, encoding);
  const path = encodeText('$.a', encoding);

  return random.pickFrom([
    // It alone shows which JSONB the statement keeps.
    ...[() => toCall(['jsonb', word]), () => toCall(['jsonb', word])],
    () => toCall(['json', word]),
    ...edits.map((edit) => () => toCall([edit, word, path, 'i:1'])),
    () => toCall(['json_remove', word, path]),
    () => toCall(['json_patch', word, pickValueWord(random, encoding)]),
    ...(canAskOnEdit(encoding)
      ? [() => buildCallOnEdit(random.pickFrom(edits), random.pickFrom(hexadecimalTexts), encoding)]
      : []),
  ])();
};

const buildRandomQuestions = (random, encoding) =>
{
  return Array.from({ length: 6000 }, () =>
  {
    const count = 2 + random.pickBelow(9);

    return buildColumnCalls(Array.from({ length: count }, () => pickColumnCall(random, encoding)));
  });
};

// The statements of a_statement_can_keep_a_text_twice in tests/src/sqlite_json/changing.rt that sqlite3 answers alike.
const buildKnownQuestions = (_, encoding) =>
{
  const encode = (text) => encodeText(text, encoding);
  const edit = (text) => toCall(['json_set', encode(text), encode('$.a'), 'i:1']);
  const [json, jsonb] = ['json', 'jsonb'].map((name) => toCall([name, encode('16')]));
  const statements = [
    [json, edit('0x10'), jsonb],
    [edit('0x10'), edit('0X10'), jsonb],
    [edit('0x10'), toCall(['jsonb', 'i:16']), toCall(['jsonb', takeBytesAs('b', encode('16'))]), jsonb, jsonb],
    ...(canAskOnEdit(encoding)
      ? [[json, ...['0x10', '0X10'].map((text) => buildCallOnEdit('json_set', text, encoding))]]
      : []),
  ];

  return statements.map(buildColumnCalls);
};

export const jsonStatementCases = createFunctionCases(82500, [
  { name: 'JSON, known calls that share a statement', buildQuestions: buildKnownQuestions },
  { name: 'JSON, random calls that share a statement', buildQuestions: buildRandomQuestions },
]);
