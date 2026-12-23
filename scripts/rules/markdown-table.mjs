const parseTableCells = (line) =>
{
  return line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
};

// The rows of the first table whose header names every one of columnNames, each an object with the cell of each column
// by its name. Empty for a text without that table.
export const parseMarkdownTable = (markdown, columnNames) =>
{
  const lines = markdown.split('\n');
  const headerIndex = lines.findIndex((line) =>
  {
    const cells = parseTableCells(line);

    return columnNames.every((columnName) => cells.includes(columnName));
  });

  if (headerIndex === -1)
  {
    return [];
  }

  const header = parseTableCells(lines[headerIndex]);
  const linesBelowHeader = lines.slice(headerIndex + 1);
  const endIndex = linesBelowHeader.findIndex((line) => !line.startsWith('|'));
  // The first line below the header is the rule that parts it from the rows.
  const rowLines = linesBelowHeader.slice(1, endIndex === -1 ? undefined : endIndex);

  return rowLines.map((line) =>
  {
    const cells = parseTableCells(line);

    return Object.fromEntries(header.map((columnName, i) => [columnName, cells[i]]));
  });
};
