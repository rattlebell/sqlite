import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildCompletenessQuestion,
  buildCreateQuestion,
  buildRunQuestion,
  buildStatementQuestion,
  formatErrorPlace,
  joinLinesBehindSemicolon,
  normalizeLineEnds,
} from './questions.mjs';

const parseStatementAnswer = (answer) =>
{
  return buildStatementQuestion('').parseAnswer(answer);
};

describe('formatErrorPlace', () =>
{
  it('marks a place near the start from the right, and one behind it from the left', () =>
  {
    assert.equal(formatErrorPlace('SELECT\ta b c', 11), '\n  SELECT a b c\n             ^--- error here');
    const statement = `SELECT ${'a'.repeat(20)} b c`;
    assert.equal(formatErrorPlace(statement, 30), `\n  ${statement}\n  ${' '.repeat(16)}error here ---^`);
  });

  it('shows 78 bytes from 50 bytes before the place on', () =>
  {
    const statement = Array.from({ length: 200 }, (_, i) => `${i % 10}`).join('');
    const [, shown, mark] = formatErrorPlace(statement, 105).split('\n');

    assert.equal(shown, `  ${statement.slice(55, 133)}`);
    assert.equal(mark, `  ${' '.repeat(36)}error here ---^`);
  });

  it('cuts no character of several bytes', () =>
  {
    const statement = Buffer.from('é'.repeat(100)).toString('latin1');
    const [, shown, mark] = formatErrorPlace(statement, 61).split('\n');

    assert.equal(shown, `  ${'é'.repeat(39)}`);
    assert.equal(mark, `  ${' '.repeat(35)}error here ---^`);
  });

  it('shows nothing without a place in the statement', () =>
  {
    assert.equal(formatErrorPlace('SELECT', null), '');
    assert.equal(formatErrorPlace('SELECT', 6), '');
  });
});

describe('buildStatementQuestion', () =>
{
  it('sends the statement itself and names no file, whose path the shell would split at a blank', () =>
  {
    const { command } = buildStatementQuestion('SELECT 1');
    assert.equal(command, '.read <<%%end-of-heredoc%%\nSELECT 1\n%%end-of-heredoc%%');
  });

  it('reads a message over lines and the place below it', () =>
  {
    const place = "\n  SELECT 'a b\n         ^--- error here";
    const answer = `Parse error near line 1 of <heredoc>: unrecognized token: "'a\nb"${place}\n`;

    assert.deepEqual(parseStatementAnswer(answer), {
      isTaken: false,
      message: `unrecognized token: "'a\nb"`,
      place: place,
    });
  });

  it('reads a message without a place', () =>
  {
    assert.deepEqual(parseStatementAnswer('Parse error near line 1 of <heredoc>: incomplete input\n'), {
      isTaken: false,
      message: 'incomplete input',
      place: '',
    });
  });

  it('reads a message without the result code, which stands before the place', () =>
  {
    const place = '\n  SELECT 1\n  ^--- error here';
    const parseMessage = (shown) =>
    {
      return parseStatementAnswer(`Parse error near line 1 of <heredoc>: ${shown}\n`).message;
    };

    assert.equal(parseMessage('string or blob too big (18)'), 'string or blob too big');
    assert.equal(parseMessage(`string or blob too big (18)${place}`), 'string or blob too big');
    const depthMessage = 'Expression tree is too large (maximum depth 40)';
    assert.equal(parseMessage(depthMessage), depthMessage);
  });

  it('finds a statement taken that has rows or fails while it runs', () =>
  {
    const errorBeforeRows = 'Parse error near line 1 of <heredoc>: a\n0|Init|0|4|0||0|\n';

    assert.deepEqual(parseStatementAnswer(errorBeforeRows), { isTaken: true });
    assert.deepEqual(parseStatementAnswer('Runtime error near line 1 of <heredoc>: a\n'), { isTaken: true });
    assert.deepEqual(parseStatementAnswer(''), { isTaken: true });
  });
});

describe('buildRunQuestion', () =>
{
  const parseRunAnswer = (answer) => buildRunQuestion('').parseAnswer(answer);

  it('sends the statement itself, whether or not a semicolon ends it', () =>
  {
    assert.equal(buildRunQuestion('SELECT 1').command, '.read <<%%end-of-heredoc%%\nSELECT 1\n%%end-of-heredoc%%');
  });

  it('reads the rows of a statement that is taken, of which there may be none', () =>
  {
    assert.deepEqual(parseRunAnswer('i:1,null\ni:2,t:\n\n'), { isTaken: true, rows: ['i:1,null', 'i:2,t:'] });
    assert.deepEqual(parseRunAnswer('\n'), { isTaken: true, rows: [] });
  });

  it('reads an error with its place, and one that comes while the statement runs, also behind rows', () =>
  {
    const place = '\n  SELECT a\n         ^--- error here';

    assert.deepEqual(parseRunAnswer(`Parse error near line 1 of <heredoc>: no such column: a${place}\n`), {
      isTaken: false,
      message: 'no such column: a',
      place: place,
    });
    const runtimeRefusal = { isTaken: false, message: 'UNIQUE constraint failed: t.a', place: '' };

    for (const start of ['Runtime error', 'Error'])
    {
      const shown = `${start} near line 1 of <heredoc>: UNIQUE constraint failed: t.a (19)\n`;

      assert.deepEqual(parseRunAnswer(shown), runtimeRefusal);
      assert.deepEqual(parseRunAnswer(`i:1\n${shown}`), runtimeRefusal);
    }
  });

  it('passes over an error outside of the heredoc', () =>
  {
    assert.equal(parseRunAnswer('Error near line 7: no such savepoint: before\n').isTaken, true);
  });
});

describe('buildCreateQuestion', () =>
{
  it('reads the texts of the schema behind the answer', () =>
  {
    const answer = 'Parse error near line 1 of <heredoc>: table t already exists\n%%schema%%\n5345\n\nab\n';

    assert.deepEqual(buildCreateQuestion('').parseAnswer(answer), {
      isTaken: false,
      message: 'table t already exists',
      place: '',
      schemaTexts: ['5345', 'ab'],
    });
  });
});

describe('buildCompletenessQuestion', () =>
{
  it('finds a statement incomplete whose .endif the shell took for a part of it', () =>
  {
    const question = buildCompletenessQuestion('SELECT 1');

    assert.equal(question.parseAnswer('<heredoc>:1: unterminated .if\n'), false);
    assert.equal(question.parseAnswer(''), true);
  });

  it('asks nothing where a line could be a command of the shell', () =>
  {
    assert.equal(buildCompletenessQuestion('SELECT 1;\n.quit'), null);
  });
});

describe('normalizeLineEnds', () =>
{
  it('drops each carriage return at the end of a line, and keeps any other', () =>
  {
    assert.equal(normalizeLineEnds('a\r\r\nb\rc\r'), 'a\nb\rc');
  });
});

describe('joinLinesBehindSemicolon', () =>
{
  it('keeps the lines before the first semicolon', () =>
  {
    assert.equal(joinLinesBehindSemicolon('a\nb;\nc\n;'), 'a\nb; c ;');
    assert.equal(joinLinesBehindSemicolon('a\nb'), 'a\nb');
  });

  it('keeps a line end within quotes, and makes a blank of a comment up to the end of its line', () =>
  {
    assert.equal(
      joinLinesBehindSemicolon("SELECT 1 -- one;\n;\nSELECT 2 -- two\n, 'a\nb' /* c\nd */;\n"),
      "SELECT 1 -- one;\n; SELECT 2   , 'a\nb' /* c d */; ",
    );
  });
});
