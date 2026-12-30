import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { blankAntt, blankC, splitRattle } from './blank-source.mjs';

const describeCases = (name, blank, cases) =>
{
  describe(name, () =>
  {
    for (const testCase of cases)
    {
      it(`blanks ${testCase.name}`, () =>
      {
        assert.equal(blank(testCase.source), testCase.blanked);
      });
    }
  });
};

describeCases('splitRattle, the code', (source) => splitRattle(source).code, [
  { name: 'a line comment', source: 'a // unsafe\nb', blanked: 'a          \nb' },
  { name: 'a nested block comment', source: 'a /* x /* y */\nz */ b', blanked: 'a             \n     b' },
  { name: 'a string with an escaped quote', source: 'a("x\\"y") b', blanked: 'a("    ") b' },
  { name: 'a comment mark in a string', source: 'a("//") b', blanked: 'a("  ") b' },
  { name: 'a character literal of a quote', source: `a('"') unsafe ('"')`, blanked: `a(' ') unsafe (' ')` },
  { name: 'an escaped character literal', source: `a('\\'') b ('\\\\') c`, blanked: `a('  ') b ('  ') c` },
  { name: 'a byte literal of a quote', source: `b'"' unsafe b'"'`, blanked: `b' ' unsafe b' '` },
  { name: 'a raw string that holds quotes', source: 'r#"a"b\\"# unsafe', blanked: 'r       # unsafe' },
  { name: 'a string over two lines', source: '"a\nb" c', blanked: '" \n " c' },
  { name: 'no lifetime', source: "fn a<'a>(b: &'a u8, c: &'a u8) {}", blanked: "fn a<'a>(b: &'a u8, c: &'a u8) {}" },
  { name: 'no block comment that never closes', source: 'a /* unsafe', blanked: 'a /* unsafe' },
]);

// What stands between the marks < and > is a contract. The marks themselves are no part of the source.
const splitCases = [
  { name: 'a clause', source: 'fn a() <ensures { b }> { c }' },
  { name: 'a clause with a star and a name', source: 'fn a() <requires* d { b }> { c }' },
  { name: 'two clauses over lines', source: 'fn a()\n    <requires { b }>\n    <ensures {\n        b\n    }>\n{ c }' },
  { name: 'when a function panics and ends', source: 'fn a() <panics_only_if { b }> <total_if { b }> { c }' },
  { name: 'a block in a clause', source: 'fn a() <ensures { b { c {} } d }> { e }' },
  { name: 'an import', source: '<ghost { from b use c }>;\nfn a() {}' },
  { name: 'an invariant', source: 'struct A { b: u8, <ghost c: { b ≤ 2 }>, d: u8 }' },
  { name: 'a ghost item with a type and a value', source: 'impl A { <ghost b: { c } = { d }>; fn e() {} }' },
  { name: 'no block behind a word that a name can be', source: 'if canceled { unsafe {} }' },
  { name: 'no longer name', source: 'fn ensures_a() { ghosts { b } }' },
  { name: 'no block that never closes', source: 'fn a() ensures { b' },
];

describe('splitRattle', () =>
{
  for (const testCase of splitCases)
  {
    it(`parts ${testCase.name} from the code`, () =>
    {
      const pieces = testCase.source.split(/[<>]/u);
      const blankPieces = pieces.map((piece) => piece.replaceAll(/[^\n]/gu, ' '));

      assert.deepEqual(splitRattle(pieces.join('')), {
        code: pieces.map((piece, i) => (i % 2 === 0 ? piece : blankPieces[i])).join(''),
        contracts: pieces.map((piece, i) => (i % 2 === 0 ? blankPieces[i] : piece)).join(''),
      });
    });
  }

  it('reads no brace of a comment or of a string in a contract', () =>
  {
    const { code } = splitRattle('fn a() ensures { b "}" /* } */ } { c }');

    assert.equal(code.trim().replaceAll(/\s+/gu, ' '), 'fn a() { c }');
  });
});

describeCases('blankAntt', blankAntt, [
  { name: 'a line comment', source: 'a -- axiom\nb', blanked: 'a         \nb' },
  { name: 'a nested block comment', source: 'a {- x {- y -}\nz -} b', blanked: 'a             \n     b' },
  { name: 'a string with an escaped quote', source: 'a "x\\"--y" b', blanked: 'a "      " b' },
  { name: 'a name between marks', source: 'a «axiom» b', blanked: 'a «     » b' },
  { name: 'a byte literal of a quote', source: `a b'"' axiom b'"' c`, blanked: `a b  ' axiom b  ' c` },
  { name: 'no two hyphens inside a name', source: 'a--b axiom', blanked: 'a--b axiom' },
  { name: 'no quote that ends a name', source: "a' b' c'", blanked: "a' b' c'" },
]);

describeCases('blankC', blankC, [
  { name: 'a line comment', source: 'a // }\nb', blanked: 'a     \nb' },
  { name: 'a block comment, which does not nest', source: 'a /* x /* y */ }', blanked: 'a              }' },
  { name: 'a brace in a string and in a character', source: `a("}", '}') }`, blanked: `a(" ", ' ') }` },
  { name: 'no string that its line does not end', source: 'a " }\n" b', blanked: 'a " }\n" b' },
]);
