// A source, blank where a search must not read, such as in a comment. Every place stays, and so does every line break.

import { blockMarks, findClosingMark, findNestedBlockEnd } from './nested-block.mjs';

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

const stringPattern = /"(?:[^"\\]|\\[^])*"/u;
const characterPattern = /'(?:\\[^](?:[^'\\]|\\[^])*|[^'\\])'/u;

// As compiler/syntax/src/scan.rt of the language reads them. A quote that closes nothing, as in a lifetime, is a token
// alone.
const rattleLanguage = buildLanguage({
  comment: /\/\/[^\n]*/u,
  literals: [/\b(?:r|br|cr)(?<hashes>#*)"[^]*?"\k<hashes>/u, stringPattern, characterPattern],
  word: /prove!|\w+|->/u,
  blockCommentMarks: { pattern: /\/\*|\*\//gu, opening: '/*' },
});

// A word of AnTT is any run of characters but these, which are written as a class of a pattern takes them. So two
// hyphens inside a word start no comment.
export const ANTT_WORD_BREAKS = String.raw`\s\(\)\{\}⦃⦄.;,@"«»`;

// A plain name between marks is that name, so it is no literal.
const anttLanguage = buildLanguage({
  comment: /--[^\n]*/u,
  literals: [stringPattern, /«(?!\w+»)[^»]*»/u, new RegExp(`b${characterPattern.source}`, 'u')],
  word: new RegExp(`[^${ANTT_WORD_BREAKS}]+`, 'u'),
  blockCommentMarks: { pattern: /\{-|-\}/gu, opening: '{-' },
});

const cLanguage = buildLanguage({
  comment: /\/\/[^\n]*|\/\*[^]*?\*\//u,
  literals: [/"(?:\\.|[^"\\\n])*"/u, /'(?:\\.|[^'\\\n])+'/u],
  word: /\w+/u,
});

// A character that takes two places in a string, such as an emoji, becomes two blanks.
const blankText = (text) =>
{
  return text.replaceAll(/[^\n]/gu, (character) => ' '.repeat(character.length));
};

// Null where no block comment starts, and for one that never closes.
const findBlockCommentEnd = (source, index, marks) =>
{
  return marks !== null && source.startsWith(marks.opening, index) ? findNestedBlockEnd(source, index, marks) : null;
};

// blankedText is what a search reads of the token. A literal keeps its first and its last character, so it does not
// vanish from between two words.
const readToken = (source, index, language) =>
{
  const blockCommentEnd = findBlockCommentEnd(source, index, language.blockCommentMarks);

  if (blockCommentEnd !== null)
  {
    const comment = source.slice(index, blockCommentEnd);

    return { index: index, text: comment, blankedText: blankText(comment) };
  }

  language.tokenPattern.lastIndex = index;
  const { 0: text, groups } = language.tokenPattern.exec(source);

  if (groups.comment !== undefined)
  {
    return { index: index, text: text, blankedText: blankText(text) };
  }

  const blankedText = groups.literal === undefined ? text : `${text[0]}${blankText(text.slice(1, -1))}${text.at(-1)}`;

  return { index: index, text: text, blankedText: blankedText };
};

const readTokens = function* (source, start, language)
{
  let index = start;

  while (index < source.length)
  {
    const token = readToken(source, index, language);
    yield token;
    index += token.text.length;
  }
};

const blankCommentsAndLiterals = (source, language) =>
{
  return Array.from(readTokens(source, 0, language), (token) => token.blankedText).join('');
};

export const blankAntt = (source) =>
{
  return blankCommentsAndLiterals(source, anttLanguage);
};

export const blankC = (source) =>
{
  return blankCommentsAndLiterals(source, cLanguage);
};

const isBlankToken = (token) =>
{
  return token.blankedText.trim() === '';
};

// The texts of the tokens in front of a block of AnTT, joined by one blank: a word, then a star or none, and a name or
// none, which a colon or an equals sign follows in a ghost item.
const contractHeadPattern = /^\S+(?: \*)?(?: \w+(?: [:=])?)?$/u;

const MAX_HEAD_TOKEN_COUNT = 4;

const ghostValueHeadPattern = /^=$/u;

const anttKeywords = ['ensures', 'ghost', 'prove!', 'requires'];

// The words beside the keywords start a clause only where one can follow, and are names of the code elsewhere.
const clauseNames = ['always', 'canceled', 'panics_only_if', 'spec', 'total_if'];

const findAnttBlockEnd = (source, start) =>
{
  const marks = readTokens(source, start, anttLanguage).filter((token) => /^[{}]$/u.test(token.text));
  const closingMark = findClosingMark(marks, blockMarks['{'].opening);

  return closingMark === null ? null : closingMark.index + 1;
};

// The place of the brace behind the head at index, or null where no such head stands. It reads no further than the
// longest head goes, since it runs at each word that can start one.
const findHeadBraceIndex = (source, index, headPattern) =>
{
  const tokens = readTokens(source, index, rattleLanguage).filter((token) => !isBlankToken(token));
  const headTexts = [];

  for (const token of tokens)
  {
    if (token.text === '{')
    {
      return headPattern.test(headTexts.join(' ')) ? token.index : null;
    }

    if (headTexts.length === MAX_HEAD_TOKEN_COUNT)
    {
      return null;
    }

    headTexts.push(token.text);
  }

  return null;
};

// The start and the end of the block behind the head at index. Null where no such head stands, and for a block that
// never closes.
const findAnttBlock = (source, index, headPattern) =>
{
  const start = findHeadBraceIndex(source, index, headPattern);
  const end = start === null ? null : findAnttBlockEnd(source, start);

  return end === null ? null : { start: start, end: end };
};

const readAnttPiece = (source, index) =>
{
  const block = findAnttBlock(source, index, contractHeadPattern);

  if (block === null)
  {
    return null;
  }

  // A ghost item with a value can state its type in a block of its own before it.
  const end = findAnttBlock(source, block.end, ghostValueHeadPattern)?.end ?? block.end;
  const head = blankCommentsAndLiterals(source.slice(index, block.start), rattleLanguage);

  return {
    text: source.slice(index, end),
    blankedText: `${head}${blankAntt(source.slice(block.start, end))}`,
    isAntt: true,
  };
};

// How many brackets are open in the signature of a function behind the token text. Null outside of a signature, which
// goes from the name of the function to its body or to its semicolon.
const countSignatureBrackets = (count, previousText, text) =>
{
  if (previousText === 'fn' && /^[\w$]/u.test(text))
  {
    return 0;
  }

  if (count === null || (count === 0 && /^[;{)\]}]$/u.test(text)))
  {
    return null;
  }

  if (/^[([{]$/u.test(text))
  {
    return count + 1;
  }

  return /^[)\]}]$/u.test(text) ? count - 1 : count;
};

// Behind such a text the name of a type is still to come.
const openTypePattern = /^(?:->|[&+:]|const|dyn|impl|mut)$/u;

const readRattlePieces = function* (source)
{
  let index = 0;
  let previous = { text: '', isAntt: false };
  let openBracketCount = null;

  while (index < source.length)
  {
    const token = readToken(source, index, rattleLanguage);
    const canClauseFollow = previous.isAntt || (openBracketCount === 0 && !openTypePattern.test(previous.text));
    const isAnttStart = anttKeywords.includes(token.text) || (canClauseFollow && clauseNames.includes(token.text));
    const anttPiece = isAnttStart ? readAnttPiece(source, index) : null;
    const piece = anttPiece ?? { ...token, isAntt: false };
    yield piece;
    index += piece.text.length;

    if (!isBlankToken(piece))
    {
      openBracketCount = countSignatureBrackets(openBracketCount, previous.text, piece.text);
      previous = piece;
    }
  }
};

// The code of an .rt file, and its contracts and proofs, which are AnTT and never run: each is blank where the other
// stands. A closure whose first clause starts with no keyword counts as code up to its body.
export const splitRattle = (source) =>
{
  const pieces = Array.from(readRattlePieces(source));

  return {
    code: pieces.map((piece) => (piece.isAntt ? blankText(piece.text) : piece.blankedText)).join(''),
    antt: pieces.map((piece) => (piece.isAntt ? piece.blankedText : blankText(piece.text))).join(''),
  };
};
