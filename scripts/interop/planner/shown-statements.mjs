// How a failed case tells which statements led to a difference.

const SHOWN_LENGTH = 200;

export const shortenStatement = (statement) => statement.slice(0, SHOWN_LENGTH);

// The differences that compare(statement) finds behind each statement, one after the other, each below its statement.
export const findDifferencesBehind = async (statements, compare) =>
{
  const differences = [];

  for (const statement of statements)
  {
    const found = await compare(statement);
    differences.push(...found.map((text) => `behind ${shortenStatement(statement)}\n${text}`));
  }

  return differences;
};

// Gives a function that notes a statement, and makes one text of the differences behind it, in a list, or an empty list
// of none. The text begins with firstLines and every statement that was noted.
export const createStatementTrail = (...firstLines) =>
{
  const statements = [];

  return (statement, differences) =>
  {
    statements.push(shortenStatement(statement));

    return differences.length === 0 ? [] : [[...firstLines, statements.join(';\n'), ...differences].join('\n')];
  };
};
