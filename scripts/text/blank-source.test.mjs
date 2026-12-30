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

// What stands between the marks < and > is AnTT. The marks themselves are no part of the source, but an arrow is.
const splitCases = [
  { name: 'a clause', source: 'fn a() <ensures { b }> { c }' },
  { name: 'a clause with a star and a name', source: 'fn a() <requires* d { b }> { c }' },
  { name: 'two clauses over lines', source: 'fn a()\n    <requires { b }>\n    <ensures {\n        b\n    }>\n{ c }' },
  { name: 'when a function panics and ends', source: 'fn a() <panics_only_if { b }> <total_if { b }> { c }' },
  { name: 'a block in a clause', source: 'fn a() <ensures { b { c {} } d }> { e }' },
  { name: 'an import', source: '<ghost { from b use c }>;\nfn a() {}' },
  { name: 'an invariant', source: 'struct A { b: u8, <ghost c: { b ≤ 2 }>, d: u8 }' },
  { name: 'a ghost item with a type and a value', source: 'impl A { <ghost b: { c } = { d }>; fn e() {} }' },
  { name: 'a proof in a body', source: 'fn a() { b; <prove! { b }>; c }' },
  ...['always', 'canceled', 'panics_only_if', 'spec', 'total_if'].flatMap((word) => [
    { name: `${word} behind a result type`, source: `fn a() -> u8 <${word} { b }> { c }` },
    { name: `${word} behind a bound`, source: `fn a() where B: C, <${word} { b }> { c }` },
  ]),
  { name: 'a clause behind one of a closure', source: 'let a = |b: u8| <requires { c }> <total_if { d }> { e };' },
  { name: 'a clause of a function that a macro names', source: 'fn $name(b: u8) <total_if { c }> { d }' },
  { name: 'a clause behind brackets', source: 'fn a(b: [u8; 2]) <total_if { c }> { d }' },
  { name: 'a clause behind braces in brackets', source: 'fn a(b: [u8; { 2 }]) <total_if { c }> { d }' },
  { name: 'no function of the name of a clause', source: 'fn total_if(x: u8) -> u8 { unsafe {} }' },
  { name: 'no variable of that name', source: 'let total_if = x; unsafe { y }' },
  { name: 'no block behind a variable total_if', source: 'if total_if { unsafe {} }' },
  { name: 'no block behind a variable panics_only_if', source: 'if panics_only_if { unsafe {} }' },
  { name: 'no block behind a variable canceled', source: 'if canceled { unsafe {} }' },
  { name: 'no function panics_only_if', source: 'fn panics_only_if(x: u8) -> u8 { unsafe {} }' },
  { name: 'no trait of the name of a clause', source: 'fn a() -> impl B + spec { c }' },
  { name: 'no block behind a variable prove', source: 'if prove { c }' },
  { name: 'no block behind a comparison of prove', source: 'if prove != b { c }' },
  { name: 'no longer name', source: 'fn ensures_a() { ghosts { b } }' },
  { name: 'no block that never closes', source: 'fn a() ensures { b' },
];

describe('splitRattle', () =>
{
  for (const testCase of splitCases)
  {
    it(`parts ${testCase.name} from the code`, () =>
    {
      const pieces = testCase.source.split(/<|(?<!-)>/u);
      const blankPieces = pieces.map((piece) => piece.replaceAll(/[^\n]/gu, ' '));

      assert.deepEqual(splitRattle(pieces.join('')), {
        code: pieces.map((piece, i) => (i % 2 === 0 ? piece : blankPieces[i])).join(''),
        antt: pieces.map((piece, i) => (i % 2 === 0 ? blankPieces[i] : piece)).join(''),
      });
    });
  }

  const removeBlankSpace = ({ code, antt }) =>
  {
    return [code, antt].map((text) => text.trim().replaceAll(/\s+/gu, ' '));
  };

  it('reads no brace of a comment or of a string in a contract', () =>
  {
    const parts = splitRattle('fn a() ensures { b "}" {- } " -} «c } d» -- axiom ? " }\n} { e }\nfn f() { g }');

    assert.deepEqual(removeBlankSpace(parts), ['fn a() { e } fn f() { g }', 'ensures { b " " « » }']);
  });

  it('reads a comment of Rattle between the word of a clause and its brace', () =>
  {
    const parts = splitRattle('fn a() ensures // b {\n /* c { */ { d } { e }');

    assert.deepEqual(removeBlankSpace(parts), ['fn a() { e }', 'ensures { d }']);
  });

  it('reads a nested block comment of Rattle between the word of a clause and its brace', () =>
  {
    const parts = splitRattle('fn a() ensures /* b /* c */ d */ { e } { f }');

    assert.deepEqual(removeBlankSpace(parts), ['fn a() { f }', 'ensures { e }']);
  });

  it('reads a line of 80 slashes between a clause and its body', () =>
  {
    const parts = splitRattle(`fn a() ensures { b }\n${'/'.repeat(80)}\n{ c }`);

    assert.deepEqual(removeBlankSpace(parts), ['fn a() { c }', 'ensures { b }']);
  });

  it('reads 40 comment lines with a link behind a ghost item', () =>
  {
    const parts = splitRattle(`impl A { ghost b: { c }\n${'// see https://sqlite.org/x\n'.repeat(40)}fn d() {} }`);

    assert.deepEqual(removeBlankSpace(parts), ['impl A { fn d() {} }', 'ghost b: { c }']);
  });

  it('keeps every place behind a character that takes two', () =>
  {
    const source = 'fn a() ensures { 𝓁 } { "😀" } // 😀';
    const { code, antt } = splitRattle(source);

    assert.deepEqual([code.length, antt.length], [source.length, source.length]);
  });
});

describeCases('blankAntt', blankAntt, [
  { name: 'a line comment', source: 'a -- axiom\nb', blanked: 'a         \nb' },
  { name: 'a nested block comment', source: 'a {- x {- y -}\nz -} b', blanked: 'a             \n     b' },
  { name: 'a string with an escaped quote', source: 'a "x\\"--y" b', blanked: 'a "      " b' },
  { name: 'a name of other characters between marks', source: 'a «b -- c» d', blanked: 'a «      » d' },
  { name: 'no plain name between marks', source: 'a «axiom» b', blanked: 'a «axiom» b' },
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
