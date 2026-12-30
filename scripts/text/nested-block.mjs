// The marks of a block: a global pattern for either one, and the text of the opening one.
export const blockMarks = {
  '<': { pattern: /[<>]/gu, opening: '<' },
  '{': { pattern: /[{}]/gu, opening: '{' },
  '(': { pattern: /[()]/gu, opening: '(' },
};

// The one of these marks, each { index, text }, that closes the block which the first one opens, or null where none
// does.
export const findClosingMark = (marks, opening) =>
{
  let depth = 0;

  for (const mark of marks)
  {
    depth += mark.text === opening ? 1 : -1;

    if (depth === 0)
    {
      return mark;
    }
  }

  return null;
};

// The place behind the mark that closes the block opening at start, or null for one that never closes. marks has the
// form of an entry of blockMarks.
export const findNestedBlockEnd = (source, start, marks) =>
{
  const matches = source.slice(start).matchAll(marks.pattern);
  const closingMark = findClosingMark(
    matches.map((match) => ({ index: start + match.index, text: match[0] })),
    marks.opening,
  );

  return closingMark === null ? null : closingMark.index + closingMark.text.length;
};
