import { computeMedian, computeSpread } from './statistics.mjs';

const headings = ['What', 'This package', 'SQLite', 'Ratio', 'Spread'];

const formatMilliseconds = (milliseconds) => `${milliseconds.toFixed(milliseconds < 10 ? 1 : 0)} ms`;

const formatPercentage = (part) => `${Math.round(part * 100)} %`;

const formatCells = ({ title, portTimes, sqliteTimes }) =>
{
  const portMedian = computeMedian(portTimes);
  const sqliteMedian = computeMedian(sqliteTimes);

  return [
    title,
    formatMilliseconds(portMedian),
    formatMilliseconds(sqliteMedian),
    (portMedian / sqliteMedian).toFixed(1),
    `${formatPercentage(computeSpread(portTimes))}, ${formatPercentage(computeSpread(sqliteTimes))}`,
  ];
};

// The table in Markdown, where a result is the title of a case with the times of each side in milliseconds.
export const formatTable = (results) =>
{
  const lines = [headings, ...results.map(formatCells)];
  const widths = headings.map((_, column) => Math.max(...lines.map((cells) => cells[column].length)));
  // The first column is text, and the others are numbers, which stand at the right.
  const formatLine = (cells) =>
  {
    const padded = cells.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i])));

    return `| ${padded.join(' | ')} |`;
  };
  const rule = widths.map((width, i) => (i === 0 ? '-'.repeat(width) : `${'-'.repeat(width - 1)}:`));
  const [headingLine, ...resultLines] = lines.map(formatLine);

  return [headingLine, `| ${rule.join(' | ')} |`, ...resultLines].join('\n');
};

export const formatMachine = ({ date, processor, coreCount, packageVersion, rattle, sqliteVersion, nodeVersion }) =>
{
  return [
    `Measured on ${date.toISOString().slice(0, 10)} on ${processor}, ${coreCount} cores:`,
    `version ${packageVersion} of this package, built by Rattle ${rattle.slice(0, 12)} with \`-O3\`,`,
    `against SQLite ${sqliteVersion} in Node ${nodeVersion}.`,
  ].join('\n');
};
