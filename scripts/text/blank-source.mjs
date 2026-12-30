// A source, blank where a search must not read, such as in a comment. Line breaks stay, so a place keeps its line.

import { findNestedBlockEnd } from './nested-block.mjs';

// The tokens of a language that a search has to know: its comments, its literals, and its words, which are read whole,
// so that no literal starts inside one. blockCommentMarks are those of block comments that nest.
const buildLanguage = ({ comment, literals, word, blockCommentMarks = null }) =>
{
  const literalSource = literals.map((literal) => literal.source).join('|');

  return {
    tokenPattern: new RegExp(`(?<comment>${comment.source})|(?<literal>${literalSource})|${word.source}|[^]`, 'uy'),
    blockCommentMarks: blockCommentMarks,
  };
};

// As compiler/syntax/src/scan.rt of the language reads them. A quote that closes nothing, as in a lifetime, is a token
// alone.
const rattleLanguage = buildLanguage({
  comment: /\/\/[^\n]*/u,
  literals: [
    /\b(?:r|br|cr)(?<hashes>#*)"[^]*?"\k<hashes>/u,
    /"(?:[^"\\]|\\[^])*"/u,
    /'(?:\\[^](?:[^'\\]|\\[^])*|[^'\\])'/u,
  ],
  word: /\w+/u,
  blockCommentMarks: { pattern: /\/\*|\*\//gu, opening: '/*' },
});

// A word of AnTT is any run of characters but these, which are written as a class of a pattern takes them. So two
// hyphens inside a word start no comment.
export const anttWordBreaks = String.raw`\s\(\)\{\}⦃⦄.;,@"«»`;

const anttLanguage = buildLanguage({
  comment: /--[^\n]*/u,
  literals: [/"(?:[^"\\]|\\[^])*"/u, /«[^»]*»/u, /b'(?:\\[^](?:[^'\\]|\\[^])*|[^'\\])'/u],
  word: new RegExp(`[^${anttWordBreaks}]+`, 'u'),
  blockCommentMarks: { pattern: /\{-|-\}/gu, opening: '{-' },
});

const cLanguage = buildLanguage({
  comment: /\/\/[^\n]*|\/\*[^]*?\*\//u,
  literals: [/"(?:\\.|[^"\\\n])*"/u, /'(?:\\.|[^'\\\n])+'/u],
  word: /\w+/u,
});

const blankText = (text) =>
{
  return text.replaceAll(/[^\n]/gu, ' ');
};

// Null where no block comment starts, and for one that never closes.
const findBlockCommentEnd = (source, index, marks) =>
{
  return marks !== null && source.startsWith(marks.opening, index) ? findNestedBlockEnd(source, index, marks) : null;
};

// A literal keeps its first and its last character, so it does not vanish from between two words.
const blankCommentsAndLiterals = (source, language) =>
{
  const parts = [];
  let index = 0;

  while (index < source.length)
  {
    const blockEnd = findBlockCommentEnd(source, index, language.blockCommentMarks);

    if (blockEnd !== null)
    {
      parts.push(blankText(source.slice(index, blockEnd)));
      index = blockEnd;
      continue;
    }

    language.tokenPattern.lastIndex = index;
    const token = language.tokenPattern.exec(source);
    const text = token[0];

    if (token.groups.comment !== undefined)
    {
      parts.push(blankText(text));
    }
    else if (token.groups.literal !== undefined)
    {
      parts.push(`${text[0]}${blankText(text.slice(1, -1))}${text.at(-1)}`);
    }
    else
    {
      parts.push(text);
    }

    index += text.length;
  }

  return parts.join('');
};

const braceMarks = { pattern: /[{}]/gu, opening: '{' };

// A ghost item, or a clause with its star and its name. The words always, canceled, and spec start a clause too, but
// can be names of the code, as in `if canceled { … }`, so what they start counts as code.
const contractStartPattern = /\b(?:ensures|ghost|panics_only_if|requires|total_if)\b[^{}]*\{/gu;

// The value of a ghost item that states its type in a block of its own.
const ghostValueStartPattern = /\s*=\s*\{/uy;

const findContractEnd = (text, start) =>
{
  const end = findNestedBlockEnd(text, start, braceMarks);

  if (end === null)
  {
    return null;
  }

  ghostValueStartPattern.lastIndex = end;

  return ghostValueStartPattern.test(text) ? findNestedBlockEnd(text, end, braceMarks) : end;
};

const cutContracts = (text) =>
{
  const pieces = [];
  let index = 0;

  for (const match of text.matchAll(contractStartPattern))
  {
    const end = match.index < index ? null : findContractEnd(text, match.index);

    if (end !== null)
    {
      pieces.push({ text: text.slice(index, match.index), isContract: false });
      pieces.push({ text: text.slice(match.index, end), isContract: true });
      index = end;
    }
  }

  return [...pieces, { text: text.slice(index), isContract: false }];
};

// The code of an .rt file, and its contracts, which are AnTT and never run: each is blank where the other stands.
export const splitRattle = (source) =>
{
  const pieces = cutContracts(blankCommentsAndLiterals(source, rattleLanguage));

  return {
    code: pieces.map((piece) => (piece.isContract ? blankText(piece.text) : piece.text)).join(''),
    contracts: pieces.map((piece) => (piece.isContract ? piece.text : blankText(piece.text))).join(''),
  };
};

export const blankAntt = (source) =>
{
  return blankCommentsAndLiterals(source, anttLanguage);
};

export const blankC = (source) =>
{
  return blankCommentsAndLiterals(source, cLanguage);
};
