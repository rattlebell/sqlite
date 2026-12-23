import { formatCall, formatEnum, formatFileHead, toPascalCase } from './rattle-text.mjs';
import { effectSymbols, functionNames, symbolsWithoutAction, valueTypes } from './types.mjs';

const treeModules = ['change', 'definition', 'expression', 'name', 'select', 'statement'];

const imports = [
  'use crate::parser::context::Context;',
  'use crate::parser::drafts::*;',
  'use crate::parser::engine::Entry;',
  'use crate::parser::reduce;',
  'use crate::text::{Span, Verbatim};',
  'use crate::tokens::Token;',
  ...treeModules.map((module) => `use crate::tree::${module}::*;`),
].join('\n');

const getType = (symbolName) =>
{
  return Object.hasOwn(valueTypes, symbolName) ? valueTypes[symbolName] : null;
};

// The variant that holds the values of a type on the stack.
const formatValueName = (type) =>
{
  return type
    .split(/\W+/u)
    .filter((word) => word !== '')
    .map((word) => `${word[0].toUpperCase()}${word.slice(1)}`)
    .join('');
};

const formatVariantName = (rule) =>
{
  const words = rule.symbols.map((symbol) => symbol.name.split('|').map(toPascalCase).join('Or'));

  return words.length === 0 ? 'Empty' : words.join('');
};

// How a value of one type becomes one of another where the difference is an Option or a Vec alone, or null.
const convertValue = (value, type, targetType) =>
{
  switch (targetType)
  {
    case type:
      return value;
    case `Option<${type}>`:
      return `Some(${value})`;
    case `Vec<${type}>`:
      return `vec![${value}]`;
    default:
      return type === targetType.replace(/^Vec</u, 'Option<') ? `${value}.into_iter().collect()` : null;
  }
};

const formatTake = (symbolName, place) =>
{
  return `take_${symbolName}(right, ${place})`;
};

// An empty token has a length and an address of 0, and SQLite has a constant for a clause that is left out.
const isDefaultAction = (action) =>
{
  return /^(?:\w+(?:\.\w+)?=(?:0|OE_Default|SQLITE_SO_UNDEFINED);)+$/u.test(action);
};

const hasEmptyValue = (type) =>
{
  return type === 'bool' || type.startsWith('Option<') || type.startsWith('Vec<');
};

// The value of a rule that only passes one on, or gives an empty one, or null for a rule that needs a function.
const formatPassedValue = (rule, type) =>
{
  const typedPlaces = [...rule.symbols.keys()].filter((place) => getType(rule.symbols[place].name) !== null);

  if (rule.symbols.length === 0 && hasEmptyValue(type) && (rule.action === '' || isDefaultAction(rule.action)))
  {
    return 'Default::default()';
  }

  if (type === 'bool' && typedPlaces.length === 0 && /^\w+=[01];$/u.test(rule.action))
  {
    return String(rule.action.endsWith('=1;'));
  }

  const passedLabel = new RegExp(`^${rule.label}=(\\w+);$`, 'u').exec(rule.action)?.[1];
  const passedPlace = rule.action === ''
    ? (typedPlaces.length === 1 ? typedPlaces[0] : undefined)
    : typedPlaces.find((place) => rule.symbols[place].label !== null && rule.symbols[place].label === passedLabel);

  if (passedPlace === undefined)
  {
    return null;
  }

  const passedName = rule.symbols[passedPlace].name;

  return convertValue(formatTake(passedName, passedPlace), getType(passedName), type);
};

// What the variant of a rule carries: the value of each nonterminal that has one, and each token with a label.
const listCarried = (rule) =>
{
  return [...rule.symbols.entries()]
    .map(([place, symbol]) =>
    {
      const type = getType(symbol.name);

      if (type !== null)
      {
        return { type: type, take: formatTake(symbol.name, place) };
      }

      return /^[A-Z]/u.test(symbol.name) && symbol.label !== null
        ? { type: 'Token', take: `take_token(right, ${place})` }
        : null;
    })
    .filter((carried) => carried !== null);
};

const formatEnumName = (symbolName) =>
{
  return `${toPascalCase(symbolName)}Rule`;
};

const formatArm = (rule) =>
{
  if (rule.passedValue !== null)
  {
    return `        ${rule.number} => Value::${formatValueName(rule.type)}(${rule.passedValue}),`;
  }

  const statement = formatCall({
    indent: '            ',
    name: `let rule = ${formatEnumName(rule.name)}::${formatVariantName(rule)}`,
    elements: listCarried(rule).map((carried) => carried.take),
    end: ';',
  });
  const call = `reduce::${functionNames[rule.name] ?? rule.name}(rule, span, context)`;
  const lines = rule.type === null
    ? [`${call};`, 'Value::Nothing']
    : [`Value::${formatValueName(rule.type)}(${call})`];

  return `        ${rule.number} => {
${statement}
            ${lines.join('\n            ')}
        }`;
};

const formatRuleEnum = (symbolName, rules) =>
{
  return formatEnum({
    doc: `The rules that give \`${symbolName}\`.`,
    name: formatEnumName(symbolName),
    variants: rules.map((rule) => ({
      name: formatVariantName(rule),
      types: listCarried(rule).map((carried) => carried.type),
      doc: rule.symbols.length === 0 ? 'Nothing.' : `\`${rule.symbols.map((symbol) => symbol.name).join(' ')}\``,
    })),
  });
};

// The value of a rule that is optimized out stands on the stack as what it was made from.
const formatTakeFunction = (symbolName, optimizedRules) =>
{
  const type = getType(symbolName);
  const arms = [[type, 'value'], ...optimizedRules
    .filter((rule) => rule.name === symbolName)
    .map((rule) => getType(rule.symbols[0].name))
    .filter((sourceType) => sourceType !== type)
    .map((sourceType) => [sourceType, convertValue('value', sourceType, type) ?? 'value.into()'])];
  const lines = arms.map(([armType, body]) => `        Value::${formatValueName(armType)}(value) => ${body},`);

  return `fn take_${symbolName}(right: &mut [Entry], place: usize) -> ${type} {
    match std::mem::replace(&mut right[place].value, Value::Nothing) {
${lines.join('\n')}
        _ => unreachable!("${symbolName} stands at place {} of the rule", place),
    }
}`;
};

const listUnique = (values) =>
{
  return [...new Set(values)];
};

const checkSymbols = (rules) =>
{
  const names = new Set(rules.map((rule) => rule.name));
  const known = [...Object.keys(valueTypes), ...effectSymbols, ...symbolsWithoutAction];
  const missing = known.find((name) => !names.has(name));

  if (missing !== undefined)
  {
    throw new Error(`the grammar has no nonterminal ${missing}, which types.mjs names`);
  }

  const unnamed = rules.find((rule) => rule.isUsed && rule.action !== '' && !known.includes(rule.name));

  if (unnamed !== undefined)
  {
    throw new Error(`${unnamed.name} has an action, but types.mjs does not name it`);
  }
};

// The text of parser/rules.rt.
export const formatRules = ({ version, rules }) =>
{
  checkSymbols(rules);

  const typedRules = rules.map((rule) =>
  {
    const type = getType(rule.name);
    const action = symbolsWithoutAction.includes(rule.name) ? '' : rule.action;

    return {
      ...rule,
      type: type,
      passedValue: type === null ? null : formatPassedValue({ ...rule, action: action }, type),
      hasArm: rule.isUsed && (type !== null || (effectSymbols.includes(rule.name) && action !== '')),
    };
  });
  const arms = typedRules.filter((rule) => rule.hasArm);
  const calledRules = arms.filter((rule) => rule.passedValue === null);
  const takenSymbols = listUnique(arms.flatMap((rule) => rule.symbols.map((symbol) => symbol.name)))
    .filter((name) => getType(name) !== null)
    .sort();
  const types = listUnique(Object.keys(valueTypes).map(getType)).sort();

  const sections = [
    formatFileHead({ version: version, content: 'The rules of the grammar with the values their symbols have', imports }),
    formatEnum({
      doc: 'The value of a symbol on the stack.',
      name: 'Value',
      variants: [
        { name: 'Nothing', doc: 'The symbol has none, or a rule took it.' },
        { name: 'Token', types: ['Token'], doc: 'A token.' },
        ...types.map((type) => ({ name: formatValueName(type), types: [type], doc: `\`${type}\`` })),
      ],
    }),
    ...listUnique(calledRules.map((rule) => rule.name))
      .sort()
      .map((name) => formatRuleEnum(name, calledRules.filter((rule) => rule.name === name))),
    `/// What the rule of a number gives for the symbols of its right side, which stand in \`right\`. \`span\` is their place.
pub(crate) fn reduce_rule(rule: usize, right: &mut [Entry], span: Span, context: &mut Context<'_>) -> Value {
    match rule {
${arms.map(formatArm).join('\n')}
        _ => Value::Nothing,
    }
}`,
    `fn take_token(right: &mut [Entry], place: usize) -> Token {
    match right[place].value {
        Value::Token(token) => token,
        _ => unreachable!("a token stands at place {} of the rule", place),
    }
}`,
    ...takenSymbols.map((name) => formatTakeFunction(name, typedRules.filter((rule) => rule.isOptimizedOut))),
  ];

  return `${sections.join('\n\n')}\n`;
};
