const MAX_LINE_LENGTH = 120;

export const capitalizeWord = (word) =>
{
  return `${word[0].toUpperCase()}${word.slice(1)}`;
};

export const toPascalCase = (name) =>
{
  return name.toLowerCase().split('_').map(capitalizeWord).join('');
};

// Fills each line of a list as far as it goes.
const wrapElements = (elements) =>
{
  const lines = [];
  let line = '   ';

  for (const element of elements)
  {
    if (line.length + element.length + 2 > MAX_LINE_LENGTH)
    {
      lines.push(line);
      line = '   ';
    }

    line += ` ${element},`;
  }

  return [...lines, line].join('\n');
};

export const formatList = ({ doc, name, type, elements }) =>
{
  return `/// ${doc}\npub const ${name}: [${type}; ${elements.length}] = [\n${wrapElements(elements)}\n];`;
};

// A name with what stands in its parentheses, on a line each where one line does not take all, or without parentheses.
export const formatCall = ({ indent, name, elements, end }) =>
{
  if (elements.length === 0)
  {
    return `${indent}${name}${end}`;
  }

  const line = `${indent}${name}(${elements.join(', ')})${end}`;

  return line.length <= MAX_LINE_LENGTH
    ? line
    : [`${indent}${name}(`, ...elements.map((element) => `${indent}    ${element},`), `${indent})${end}`].join('\n');
};

export const formatEnum = ({ doc, derives, name, variants }) =>
{
  const variantNames = variants.map((variant) => variant.name);

  if (new Set(variantNames).size !== variantNames.length)
  {
    throw new Error(`two variants of ${name} have one name`);
  }

  const lines = variants.flatMap((variant) => [
    ...(variant.doc === undefined ? [] : [`    /// ${variant.doc}`]),
    formatCall({
      indent: '    ',
      name: variant.name,
      elements: variant.types ?? [],
      end: variant.number === undefined ? ',' : ` = ${variant.number},`,
    }),
  ]);
  const deriveLines = derives === undefined ? '' : `#[derive(${derives})]\n`;

  return `/// ${doc}\n${deriveLines}pub enum ${name} {\n${lines.join('\n')}\n}`;
};

export const formatFileHead = ({ version, content, imports }) =>
{
  return `#![dialect(Rust)]
//! ${content} of SQLite ${version}, made from its source.
//!
//! \`scripts/write-grammar.sh\` writes this file. Do not edit it.

${imports}`;
};
