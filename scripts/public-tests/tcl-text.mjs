// The words and the lists of Tcl, as far as they can be read without running anything.

const escapes = { a: '\u0007', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
const escapePattern = /\\(?:\n[ \t]*|x([0-9A-Fa-f]{1,2})|u([0-9A-Fa-f]{1,4})|([0-7]{1,3})|([^]))/gu;

const replaceEscapes = (text) =>
{
  return text.replaceAll(escapePattern, (escape, hex, unicode, octal, character) =>
  {
    if (escape.startsWith('\\\n'))
    {
      return ' ';
    }

    if (character !== undefined)
    {
      return escapes[character] ?? character;
    }

    return String.fromCodePoint(octal === undefined ? Number.parseInt(hex ?? unicode, 16) : Number.parseInt(octal, 8));
  });
};

const countLines = (text) => text.split('\n').length - 1;

const failAt = (text, place, fault) =>
{
  throw new Error(`line ${countLines(text.slice(0, place)) + 1}: ${fault}`);
};

// The place behind the brace that closes the one at start.
const findBraceEnd = (text, start) =>
{
  let depth = 0;

  for (let i = start; i < text.length; i += 1)
  {
    if (text[i] === '\\')
    {
      i += 1;
    }
    else if (text[i] === '{')
    {
      depth += 1;
    }
    else if (text[i] === '}')
    {
      depth -= 1;

      if (depth === 0)
      {
        return i + 1;
      }
    }
  }

  return failAt(text, start, 'no end of a brace');
};

// The place behind the bracket that closes the one at start.
const findBracketEnd = (text, start) =>
{
  let i = start + 1;

  while (i < text.length && text[i] !== ']')
  {
    if (text[i] === '\\')
    {
      i += 2;
    }
    else if (text[i] === '[')
    {
      i = findBracketEnd(text, i);
    }
    else if (text[i] === '{')
    {
      i = findBraceEnd(text, i);
    }
    else if (text[i] === '"' && /[\s[]/u.test(text[i - 1]))
    {
      i = findQuoteEnd(text, i);
    }
    else
    {
      i += 1;
    }
  }

  return i < text.length ? i + 1 : failAt(text, start, 'no end of a bracket');
};

// The place of the first match of the sticky pattern end from start on, with every command in brackets left out, or
// that of the end of the text.
const findOutsideBrackets = (text, start, end) =>
{
  let i = start;

  while (i < text.length)
  {
    end.lastIndex = i;

    if (end.test(text))
    {
      return i;
    }

    if (text[i] === '[')
    {
      i = findBracketEnd(text, i);
    }
    else
    {
      i += text[i] === '\\' ? 2 : 1;
    }
  }

  return text.length;
};

const findQuoteEnd = (text, start) =>
{
  const end = findOutsideBrackets(text, start + 1, /"/uy);

  return end < text.length ? end + 1 : failAt(text, start, 'no end of a quote');
};

const isSubstituted = (text) => /(?:^|[^\\])(?:\\\\)*(?:\$(?:[\w({]|::)|\[)/u.test(text);

const buildSubstitutedWord = (source, text) =>
{
  return { source: source, value: isSubstituted(text) ? null : replaceEscapes(text) };
};

// { word, end }: the word at start, and the place behind it.
const readWord = (text, start) =>
{
  if (text.startsWith('{*}', start) && /[^\s;]/u.test(text[start + 3] ?? ''))
  {
    const { word, end } = readWord(text, start + 3);

    return { word: { source: `{*}${word.source}`, value: null }, end: end };
  }

  if (text[start] === '{')
  {
    const end = findBraceEnd(text, start);
    const value = text.slice(start + 1, end - 1).replaceAll(/\\\n[ \t]*/gu, ' ');

    return { word: { source: text.slice(start, end), value: value }, end: end };
  }

  if (text[start] === '"')
  {
    const end = findQuoteEnd(text, start);

    return { word: buildSubstitutedWord(text.slice(start, end), text.slice(start + 1, end - 1)), end: end };
  }

  const end = findOutsideBrackets(text, start, /[\s;]|\\\r?\n/uy);
  const source = text.slice(start, end);

  return { word: buildSubstitutedWord(source, source), end: end };
};

const skipMatch = (text, start, pattern) =>
{
  const sticky = new RegExp(pattern, 'uy');
  sticky.lastIndex = start;

  return start + sticky.exec(text)[0].length;
};

const skipBlanks = (text, start) => skipMatch(text, start, /(?:[ \t\r\v\f]|\\\r?\n)*/u);

const skipComment = (text, start) => skipMatch(text, start, /(?:\\[^]|[^\n\\])*/u);

// The commands of a script, each { line, source, words }, and each word { source, value }, where value is null for one
// that only a run of Tcl gives. firstLine is the line of the file that the script starts on.
export const parseTclScript = (text, firstLine = 1) =>
{
  const commands = [];
  let place = 0;
  let line = firstLine;
  let countedPlace = 0;

  while (place < text.length)
  {
    place = skipBlanks(text, place);

    if (text[place] === '\n' || text[place] === ';')
    {
      place += 1;
    }
    else if (text[place] === '#')
    {
      place = skipComment(text, place);
    }
    else if (place < text.length)
    {
      const start = place;
      const words = [];
      line += countLines(text.slice(countedPlace, start));
      countedPlace = start;

      while (place < text.length && !/[\n;]/u.test(text[place]))
      {
        const { word, end } = readWord(text, place);
        words.push(word);
        place = skipBlanks(text, end);
      }

      commands.push({ line: line, source: text.slice(start, place), words: words });
    }
  }

  return commands;
};

const listElementPattern = /\{|"((?:[^"\\]|\\[^])*)"|((?:[^\s\\]|\\[^])+)/uy;

// The elements of a list, or null where the text is none.
export const parseTclList = (text) =>
{
  const elements = [];
  let place = text.search(/\S/u);

  while (place !== -1 && place < text.length)
  {
    listElementPattern.lastIndex = place;
    const match = listElementPattern.exec(text);

    if (match === null)
    {
      return null;
    }

    if (match[0] === '{')
    {
      try
      {
        const end = findBraceEnd(text, place);
        elements.push(text.slice(place + 1, end - 1).replaceAll(/\\\n[ \t]*/gu, ' '));
        place = end;
      }
      catch
      {
        return null;
      }
    }
    else
    {
      elements.push(replaceEscapes(match[1] ?? match[2]));
      place = listElementPattern.lastIndex;
    }

    if (place < text.length && !/\s/u.test(text[place]))
    {
      return null;
    }

    const blanks = text.slice(place).search(/\S/u);
    place = blanks === -1 ? -1 : place + blanks;
  }

  return elements;
};

const hasBalancedBraces = (element) =>
{
  let depth = 0;

  for (const [brace] of element.replaceAll(/\\[^]/gu, '').matchAll(/[{}]/gu))
  {
    depth += brace === '{' ? 1 : -1;

    if (depth < 0)
    {
      return false;
    }
  }

  return depth === 0 && !/(?:^|[^\\])(?:\\\\)*\\(?:\n|$)/u.test(element);
};

const formatElement = (element) =>
{
  if (element === '')
  {
    return '{}';
  }

  // TclScanElement in tclUtil.c: a quote or a closing bracket alone gets a backslash, all else that needs it braces.
  const needsBraces = /^["{]|[\s;$[\\{}]/u.test(element);

  if (needsBraces && hasBalancedBraces(element))
  {
    return `{${element}}`;
  }

  return element
    .replaceAll(/[\]"\s;$[\\{}]/gu, (character) =>
    {
      const letter = Object.keys(escapes).find((name) => escapes[name] === character);

      return `\\${letter ?? character}`;
    });
};

export const formatTclList = (elements) => elements.map(formatElement).join(' ');
