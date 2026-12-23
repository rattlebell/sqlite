import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseMarkdownTable } from './markdown-table.mjs';

const markdown = [
  '# sqlite',
  '',
  '| Path | What it holds |',
  '| ---- | ------------- |',
  '| `tests` | the test program |',
  '',
  '| Message | Reason |',
  '| ------- | ------ |',
  '| `near "…"` |  |',
  '| `too many` | a view |',
].join('\n');

describe('parseMarkdownTable', () =>
{
  it('reads the rows of the table that has the columns, up to the end of the text', () =>
  {
    assert.deepEqual(parseMarkdownTable(markdown, ['Reason', 'Message']), [
      { Message: '`near "…"`', Reason: '' },
      { Message: '`too many`', Reason: 'a view' },
    ]);
  });

  it('ends a table at the first line that is no row', () =>
  {
    assert.deepEqual(parseMarkdownTable(markdown, ['Path']), [
      { 'Path': '`tests`', 'What it holds': 'the test program' },
    ]);
  });

  it('reads no row from a text without a table that has every column', () =>
  {
    assert.deepEqual(parseMarkdownTable(markdown, ['Path', 'Message']), []);
  });
});
