import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatTclList, parseTclList, parseTclScript } from './tcl-text.mjs';

const parseValues = (script) => parseTclScript(script).map(({ words }) => words.map((word) => word.value));

describe('parseTclScript', () =>
{
  it('gives each command its line and its text', () =>
  {
    const commands = parseTclScript('# a {\nset a 1; set b {\n2}\n\nset c 3', 10);

    assert.deepEqual(commands.map(({ line, source }) => [line, source]), [
      [11, 'set a 1'], [11, 'set b {\n2}'], [14, 'set c 3'],
    ]);
  });

  it('reads words in braces as they are, and the escapes of all others', () =>
  {
    assert.deepEqual(parseValues('a {b {c} \\} $d} "e\\n[f]" "g\\th;" i\\ j'), [
      ['a', 'b {c} \\} $d', null, 'g\th;', 'i j'],
    ]);
  });

  it('gives no value for a word that Tcl would have to compute', () =>
  {
    assert.deepEqual(parseValues('a $b x$b [c "]" {]}]d {*}$e {*}{f g} ${h} "$.a"'), [
      ['a', null, null, null, null, null, null, '$.a'],
    ]);
  });

  it('joins lines that end in a backslash', () =>
  {
    assert.deepEqual(parseValues('a b\\\n  c \\\n d {e \\\n   f}\ng'), [['a', 'b', 'c', 'd', 'e  f'], ['g']]);
  });

  it('names the line of what has no end', () =>
  {
    assert.throws(() => parseTclScript('a\nb {c'), { message: 'line 2: no end of a brace' });
    assert.throws(() => parseTclScript('a "b'), { message: 'line 1: no end of a quote' });
    assert.throws(() => parseTclScript('a [b'), { message: 'line 1: no end of a bracket' });
  });
});

describe('parseTclList', () =>
{
  it('reads elements in braces, in quotes, and bare', () =>
  {
    assert.deepEqual(parseTclList(' 1 {} {a {b} c}\n"d e" f\\ g x{y '), ['1', '', 'a {b} c', 'd e', 'f g', 'x{y']);
    assert.deepEqual(parseTclList(' \n'), []);
  });

  it('gives null for a text that is no list', () =>
  {
    assert.equal(parseTclList('{a'), null);
    assert.equal(parseTclList('{a}b'), null);
  });
});

describe('formatTclList', () =>
{
  it('writes each element so that a list of them is read the same', () =>
  {
    const elements = ['', 'a', 'b c', '{"a":1}', 'x{', 'a\\', '$a[b]', 'n\nl', '"q"', 'a"b', 'a]b'];

    assert.deepEqual(parseTclList(formatTclList(elements)), elements);
    assert.equal(formatTclList(['', 'a', 'b c', '[1,"x"]', 'x{ y']), '{} a {b c} {[1,"x"]} x\\{\\ y');
  });
});
