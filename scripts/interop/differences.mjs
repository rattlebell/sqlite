import assert from 'node:assert/strict';

const SHOWN_DIFFERENCES = 20;

// Each difference is a text that a reader can follow up, with both answers.
export const expectNoDifferences = (differences) =>
{
  // A text can have several lines.
  const shown = differences.slice(0, SHOWN_DIFFERENCES).join('\n\n');
  assert.equal(differences.length, 0, `${differences.length} answers differ, of which the first are:\n\n${shown}`);
};
