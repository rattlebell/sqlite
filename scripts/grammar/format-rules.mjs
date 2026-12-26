import { capitalizeWord, formatCall, formatEnum, formatFileHead, toPascalCase } from './rattle-text.mjs';
import { effectSymbols, functionNames, symbolsWithoutAction, valueTypes } from './types.mjs';

const treeModules = ['change', 'definition', 'expression', 'name', 'select', 'statement'];

const imports = [
  'use rattlebell__sqlite_format::SortDirection;',
  '',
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

const listUnique = (values) =>
{
  return [...new Set(values)];
};

// The variant that holds the values of a type on the stack.
const formatValueName = (type) =>
{
  return type.split(/\W+/u).filter((word) => word !== '').map(capitalizeWord).join('');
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

// The other types a value stands on the stack as, by its own type: the value of a rule that is optimized out stays what
// it was made from.
const groupSourceTypes = (rules) =>
{
  const pairs = rules
    .filter((rule) => rule.reduction === 'optimized out')
    .map((rule) => ({ type: getType(rule.name), sourceType: getType(rule.symbols[0].name) }))
    .filter((pair) => pair.type !== null && pair.type !== pair.sourceType);
  const groups = Map.groupBy(pairs, (pair) => pair.type);

  return new Map([...groups].map(([type, group]) => [type, listUnique(group.map((pair) => pair.sourceType))]));
};

const formatTakeName = (type) =>
{
  return `take_${formatValueName(type).replaceAll(/(?<=[a-z])(?=[A-Z])/gu, '_').toLowerCase()}`;
};

const formatTake = (type, place, sourceTypes) =>
{
  return sourceTypes.has(type)
    ? `${formatTakeName(type)}(right, ${place})`
    : `take!(right, ${place}, ${formatValueName(type)})`;
};

// A symbol with the type of its value and the text that takes it. Both are null where no rule needs the value, as that
// of a token without a label.
const addValue = (symbol, place, sourceTypes) =>
{
  const tokenType = symbol.label === null ? null : 'Token';
  const type = symbol.isToken ? tokenType : getType(symbol.name);

  return { ...symbol, type: type, take: type === null ? null : formatTake(type, place, sourceTypes) };
};

// An empty token has a length and an address of 0, and SQLite has a constant for a clause that is left out.
const isDefaultAction = (action) =>
{
  return /^(?:\w+(?:\.\w+)?=(?:0|OE_Default|SQLITE_SO_UNDEFINED);)*$/u.test(action);
};

// What append_items takes for a list with an item behind it, which may be left out, or null for other types.
const listAppendedValues = (list, item, type) =>
{
  const itemType = /^Vec<(.*)>$/u.exec(type)?.[1];

  if (itemType === undefined || list.type !== type)
  {
    return null;
  }

  switch (item.type)
  {
    case itemType:
      return [list.take, `[${item.take}]`];
    case `Option<${itemType}>`:
      return [list.take, item.take];
    default:
      return null;
  }
};

// The value of a rule that only passes one on, appends one to a list, or gives an empty one, as a text or a name with
// what stands in its parentheses, or null for a rule that needs a function.
const formatPassedValue = (rule, type) =>
{
  const values = rule.symbols.filter((symbol) => symbol.type !== null && !symbol.isToken);

  if (rule.symbols.length === 0 && isDefaultAction(rule.action))
  {
    return { name: 'Default::default()', elements: [] };
  }

  if (type === 'bool' && values.length === 0 && /^\w+=[01];$/u.test(rule.action))
  {
    return { name: String(rule.action.endsWith('=1;')), elements: [] };
  }

  if (rule.action === '' && values.length === 2)
  {
    const elements = listAppendedValues(values[0], values[1], type);

    return elements === null ? null : { name: 'append_items', elements: elements };
  }

  const passedLabel = new RegExp(`^${rule.label}=(\\w+);$`, 'u').exec(rule.action)?.[1];
  const passed = rule.action === ''
    ? (values.length === 1 ? values[0] : undefined)
    : values.find((symbol) => symbol.label !== null && symbol.label === passedLabel);
  const value = passed === undefined ? null : convertValue(passed.take, passed.type, type);

  return value === null ? null : { name: value, elements: [] };
};

// What the variant of a rule carries: the value of each nonterminal that has one, and each token with a label.
const listCarried = (rule) =>
{
  return rule.symbols.filter((symbol) => symbol.type !== null);
};

const formatEnumName = (symbolName) =>
{
  return `${toPascalCase(symbolName)}Rule`;
};

const formatArm = (rule) =>
{
  if (rule.passedValue !== null)
  {
    return formatCall({
      indent: '        ',
      name: `${rule.number} => Value::${formatValueName(rule.type)}(${rule.passedValue.name}`,
      elements: rule.passedValue.elements,
      end: '),',
    });
  }

  const statement = formatCall({
    indent: '            ',
    name: `let rule = ${formatEnumName(rule.name)}::${formatVariantName(rule)}`,
    elements: listCarried(rule).map((symbol) => symbol.take),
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
      types: listCarried(rule).map((symbol) => symbol.type),
      doc: rule.symbols.length === 0 ? 'Nothing.' : `\`${rule.symbols.map((symbol) => symbol.name).join(' ')}\``,
    })),
  });
};

const formatTakeFunction = (type, sourceTypes) =>
{
  const valueName = formatValueName(type);
  const arms = sourceTypes.map((sourceType) =>
  {
    const value = convertValue('value', sourceType, type) ?? 'value.into()';

    return `        Value::${formatValueName(sourceType)}(value) => ${value},`;
  });

  return `fn ${formatTakeName(type)}(right: &mut [Entry], place: usize) -> ${type} {
    match std::mem::replace(&mut right[place].value, Value::Nothing) {
        Value::${valueName}(value) => value,
${arms.join('\n')}
        _ => unreachable!("a value of ${valueName} stands at place {} of the rule", place),
    }
}`;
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

  const unnamed = rules
    .filter((rule) => rule.reduction === 'reduces' && rule.action !== '')
    .find((rule) => !known.includes(rule.name));

  if (unnamed !== undefined)
  {
    throw new Error(`${unnamed.name} has an action, but types.mjs does not name it`);
  }
};

const valueMacro = `/// Takes the value of the symbol at a place of the rule, which is of this variant.
macro_rules! take {
    ($right:ident, $place:literal, $variant:ident) => {
        match std::mem::replace(&mut $right[$place].value, Value::Nothing) {
            Value::$variant(value) => value,
            _ => unreachable!("a value of {} stands at place {} of the rule", stringify!($variant), $place),
        }
    };
}`;

const appendFunction = `fn append_items<T>(mut list: Vec<T>, items: impl IntoIterator<Item = T>) -> Vec<T> {
    list.extend(items);
    list
}`;

// The text of parser/rules.rt.
export const formatRules = ({ version, rules }) =>
{
  checkSymbols(rules);

  const sourceTypes = groupSourceTypes(rules);
  const typedRules = rules.map((rule) =>
  {
    const type = getType(rule.name);
    const action = symbolsWithoutAction.includes(rule.name) ? '' : rule.action;
    const symbols = rule.symbols.map((symbol, place) => addValue(symbol, place, sourceTypes));

    return {
      ...rule,
      type: type,
      symbols: symbols,
      passedValue: type === null ? null : formatPassedValue({ ...rule, action: action, symbols: symbols }, type),
      hasArm: rule.reduction === 'reduces' && (type !== null || (effectSymbols.includes(rule.name) && action !== '')),
    };
  });
  const arms = typedRules.filter((rule) => rule.hasArm);
  const calledRules = arms.filter((rule) => rule.passedValue === null);
  const takenTypes = listUnique(arms.flatMap((rule) => listCarried(rule).map((symbol) => symbol.type))).sort();
  const types = listUnique(Object.values(valueTypes)).sort();

  const sections = [
    formatFileHead({ version: version, content: 'The rules of the grammar with the values their symbols have', imports }),
    formatEnum({
      doc: 'The value of a symbol on the stack.',
      name: 'Value',
      variants: [
        { name: 'Nothing', doc: 'The symbol has none, or a rule took it.' },
        { name: 'Token', types: ['Token'], doc: 'A token.' },
        ...types.map((type) => ({ name: formatValueName(type), types: [type] })),
      ],
    }),
    ...listUnique(calledRules.map((rule) => rule.name))
      .sort()
      .map((name) => formatRuleEnum(name, calledRules.filter((rule) => rule.name === name))),
    valueMacro,
    `/// What the rule of a number gives for the symbols of its right side, which stand in \`right\`. \`span\` is their place.
pub(crate) fn reduce_rule(rule: usize, right: &mut [Entry], span: Span, context: &mut Context<'_>) -> Value {
    match rule {
${arms.map(formatArm).join('\n')}
        _ => Value::Nothing,
    }
}`,
    ...takenTypes
      .filter((type) => sourceTypes.has(type))
      .map((type) => formatTakeFunction(type, sourceTypes.get(type))),
    appendFunction,
  ];

  return `${sections.join('\n\n')}\n`;
};
