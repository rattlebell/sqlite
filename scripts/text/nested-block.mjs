// The place behind the mark that closes the block opening at start, or null for one that never closes. marks holds a
// global pattern for either mark and the text of the opening one.
export const findNestedBlockEnd = (source, start, marks) =>
{
  let depth = 0;

  for (const mark of source.slice(start).matchAll(marks.pattern))
  {
    depth += mark[0] === marks.opening ? 1 : -1;

    if (depth === 0)
    {
      return start + mark.index + mark[0].length;
    }
  }

  return null;
};
