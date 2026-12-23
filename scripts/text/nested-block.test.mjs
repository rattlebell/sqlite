import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findNestedBlockEnd } from './nested-block.mjs';

const braces = { pattern: /[{}]/gu, opening: '{' };
const commentMarks = { pattern: /\/\*|\*\//gu, opening: '/*' };

describe('findNestedBlockEnd', () =>
{
  const cases = [
    { name: 'a block without another', source: '{a} b}', start: 0, marks: braces, end: 3 },
    { name: 'blocks in a block', source: '{a {b} {c {d}}} e', start: 0, marks: braces, end: 15 },
    { name: 'a block behind another', source: '{a} {b} c', start: 4, marks: braces, end: 7 },
    { name: 'marks of two characters', source: 'a /* b /* c */ d */ e', start: 2, marks: commentMarks, end: 19 },
    { name: 'a block that never closes', source: '{a {b}', start: 0, marks: braces, end: null },
  ];

  for (const testCase of cases)
  {
    it(`finds the end of ${testCase.name}`, () =>
    {
      assert.equal(findNestedBlockEnd(testCase.source, testCase.start, testCase.marks), testCase.end);
    });
  }
});
