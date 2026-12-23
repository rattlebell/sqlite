import { formatEnum, formatFileHead, formatList, toPascalCase } from './rattle-text.mjs';
import { readArray, readDefinedNumber } from './read-parser.mjs';

// The kinds the tokenizer gives that no rule of the grammar holds.
const kindsOutsideTheRules = ['SPACE', 'COMMENT', 'ILLEGAL'];

// No token has the kind ANY, which a rule holds for whatever does not fit elsewhere.
const WILDCARD_NAME = 'ANY';

const tables = [
  { cName: 'yy_action', name: 'ACTIONS', type: 'u16', doc: 'What to do, by an offset of a state plus a symbol.' },
  { cName: 'yy_lookahead', name: 'LOOKAHEADS', type: 'u16', doc: 'The symbol each entry of `ACTIONS` is for.' },
  { cName: 'yy_shift_ofst', name: 'SHIFT_OFFSETS', type: 'u16', doc: 'Where the tokens of a state begin in `ACTIONS`.' },
  {
    cName: 'yy_reduce_ofst',
    name: 'REDUCE_OFFSETS',
    type: 'i16',
    doc: 'Where the nonterminals of a state begin in `ACTIONS`, for the states that have any.',
  },
  { cName: 'yy_default', name: 'DEFAULT_ACTIONS', type: 'u16', doc: 'What a state does where `ACTIONS` says nothing.' },
  {
    cName: 'yyFallback',
    name: 'FALLBACKS',
    type: 'u16',
    doc: 'The kind of token that each may stand for where it does not parse as itself, or 0.',
  },
  { cName: 'yyRuleInfoLhs', name: 'RULE_SYMBOLS', type: 'u16', doc: 'The nonterminal each rule gives.' },
];

const constants = [
  { cName: 'YYWILDCARD', name: 'WILDCARD', doc: 'The symbol that stands for any token.' },
  { cName: 'YYSTACKDEPTH', name: 'FIRST_STACK_DEPTH', doc: 'The entries of the stack before it grows.' },
  { cName: 'YY_MAX_SHIFT', name: 'MAX_SHIFT', doc: 'The last action that shifts and goes to the state of its number.' },
  { cName: 'YY_MIN_SHIFTREDUCE', name: 'MIN_SHIFT_REDUCE', doc: 'The first action that shifts and then reduces.' },
  { cName: 'YY_MAX_SHIFTREDUCE', name: 'MAX_SHIFT_REDUCE', doc: 'The last action that shifts and then reduces.' },
  { cName: 'YY_ERROR_ACTION', name: 'ERROR_ACTION', doc: 'The action of a token that fits nowhere.' },
  { cName: 'YY_ACCEPT_ACTION', name: 'ACCEPT_ACTION', doc: 'The action at the end of the input.' },
  { cName: 'YY_MIN_REDUCE', name: 'MIN_REDUCE', doc: 'The action that reduces by rule 0; those of the others follow.' },
];

const isToken = (symbolName) =>
{
  return /^[A-Z]/u.test(symbolName);
};

const formatTokenKinds = (rules, keywords, tokenNumbers) =>
{
  const names = new Set([
    ...rules.flatMap((rule) => rule.symbols.map((symbol) => symbol.name).filter(isToken)).flatMap((name) => name.split('|')),
    ...keywords.map((keyword) => keyword.kind),
    ...kindsOutsideTheRules,
  ]);
  names.delete(WILDCARD_NAME);
  const variants = [...names]
    .map((name) => ({ name: name, number: tokenNumbers.get(name) }))
    .sort((left, right) => left.number - right.number)
    .map((kind) => ({ name: toPascalCase(kind.name), number: kind.number, doc: `\`TK_${kind.name}\`.` }));

  return formatEnum({
    doc: 'The kind of a token, named after its constant in SQLite. The number is its symbol in the grammar.',
    derives: 'Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash',
    name: 'TokenKind',
    variants: [{ name: 'EndOfText', number: 0, doc: 'The end of the text, which SQLite names 0.' }, ...variants],
  });
};

const formatPrecedence = (precedences) =>
{
  const levels = Map.groupBy(precedences, (entry) => entry.precedence);
  const arms = [...levels].map(([level, entries]) =>
  {
    const kinds = entries.map((entry) => `TokenKind::${toPascalCase(entry.kind)}`);

    return `            ${kinds.join('\n            | ')} => Some(${level}),`;
  });

  return `impl TokenKind {
    /// How tight an operator binds, the tightest with the largest number. \`None\` for a token that is no operator.
    pub(crate) fn precedence(self) -> Option<u8> {
        match self {
${arms.join('\n')}
            _ => None,
        }
    }
}`;
};

// The text of grammar.rt.
export const formatTables = ({ version, parser, tokenNumbers, keywords, precedences, rules }) =>
{
  const lengths = readArray(parser, 'yyRuleInfoNRhs').map((length) => String(-Number(length)));
  const sections = [
    formatFileHead({
      version: version,
      content: 'The tokens, the keywords, and the tables of the parser',
      imports: 'use std::lang::rust::native::{Eq, Hash, Ord, PartialEq, PartialOrd};',
    }),
    formatTokenKinds(rules, keywords, tokenNumbers),
    formatPrecedence(precedences),
    formatList({
      doc: 'Each keyword with its kind, in the order of their bytes.',
      name: 'KEYWORDS',
      type: '(&str, TokenKind)',
      elements: keywords.map((keyword) => `("${keyword.word}", TokenKind::${toPascalCase(keyword.kind)})`),
    }),
    ...constants.map((constant) => (
      `/// ${constant.doc}\npub const ${constant.name}: u16 = ${readDefinedNumber(parser, constant.cName)};`
    )),
    ...tables.map((table) => formatList({ ...table, elements: readArray(parser, table.cName) })),
    formatList({ doc: 'How many symbols each rule takes.', name: 'RULE_LENGTHS', type: 'u8', elements: lengths }),
  ];

  return `${sections.join('\n\n')}\n`;
};
