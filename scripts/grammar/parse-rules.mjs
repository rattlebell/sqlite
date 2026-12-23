// Parses the rules of parse.y after its #if lines are resolved: Lemon numbers them in the C it writes, but their labels
// and their actions stand here alone.

import { findNestedBlockEnd } from '../text/nested-block.mjs';

const blockMarks = { pattern: /[{}]/gu, opening: '{' };

// A brace in a comment or in a string closes no block.
const blankCommentsAndStrings = (source) =>
{
  const pattern = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])+'/gu;

  return source.replaceAll(pattern, (match) => (match.startsWith('/') ? ' ' : '""'));
};

const findBlockEnd = (source, start) =>
{
  const end = findNestedBlockEnd(source, start, blockMarks);

  if (end === null)
  {
    throw new Error('a block of the grammar has no end');
  }

  return end;
};

const matchAt = (source, pattern, start) =>
{
  const sticky = new RegExp(pattern, 'uy');
  sticky.lastIndex = start;

  return sticky.exec(source);
};

const skipSpace = (source, start) =>
{
  return start + matchAt(source, String.raw`\s*`, start)[0].length;
};

// The directives whose list of symbols a point ends. Each other one ends with a block or with its line.
const listDirective = String.raw`%(?:left|right|nonassoc|fallback|token|wildcard|token_class)\b([^.]*)\.`;
const blockDirective = String.raw`%\w+(?:[ \t]+\w+)?\s*(?=\{)`;
const lineDirective = String.raw`%\w+[^\n]*`;

const rulePattern = String.raw`(\w+)(?:\((\w+)\))?\s*::=([^.]*)\.\s*(?:\[\w+\]\s*)?`;

const parseSymbol = (text) =>
{
  const match = /^([\w|]+)(?:\((\w+)\))?$/u.exec(text);

  if (match === null)
  {
    throw new Error(`"${text}" is no symbol of a rule`);
  }

  return { name: match[1], label: match[2] ?? null };
};

// Each rule in the order of the file, the classes of tokens written out as Lemon does: the nonterminal it gives with
// its label, its symbols with theirs, and its action without blanks, empty where it has none. A symbol in capitals is
// a token.
export const parseRules = (grammar) =>
{
  const source = blankCommentsAndStrings(grammar);
  const tokenClasses = new Map();
  const rules = [];
  let position = skipSpace(source, 0);

  while (position < source.length)
  {
    const rule = matchAt(source, rulePattern, position);
    const list = matchAt(source, listDirective, position);
    const block = matchAt(source, blockDirective, position);
    const directive = list ?? block ?? matchAt(source, lineDirective, position);

    if (rule !== null)
    {
      const [whole, name, label, right] = rule;
      position += whole.length;
      const actionEnd = source[position] === '{' ? findBlockEnd(source, position) : position;
      rules.push({
        name: name,
        label: label ?? null,
        symbols: right.split(/\s+/u).filter((part) => part !== '').map(parseSymbol),
        action: source.slice(position + 1, actionEnd - 1).replaceAll(/\s+/gu, ''),
      });
      position = actionEnd;
    }
    else if (directive !== null)
    {
      if (list !== null && list[0].startsWith('%token_class'))
      {
        const [name, tokens] = list[1].trim().split(/\s+/u);
        tokenClasses.set(name, tokens);
      }

      position += directive[0].length;
      position = directive === block ? findBlockEnd(source, position) : position;
    }
    else
    {
      throw new Error(`no rule and no directive begins at "${source.slice(position, position + 40)}"`);
    }

    position = skipSpace(source, position);
  }

  return rules.map((rule) => ({
    ...rule,
    symbols: rule.symbols.map((symbol) =>
    {
      const name = tokenClasses.get(symbol.name) ?? symbol.name;

      return { ...symbol, name: name, isToken: /^[A-Z]/u.test(name) };
    }),
  }));
};
