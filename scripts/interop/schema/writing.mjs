// How the statements of changes.mjs and creations.mjs are written: with names in every kind of quotes, and with blanks and
// comments in every place where a statement may have them. A statement is a list of tokens until then.

const plainBlanks = [' '];
const blanks = [' ', ' ', ' ', '  ', '\t', ' /* c */ ', '/*)*/', " /* ( ' */ ", '/* , */ '];
const lineBlanks = ['\n', '\n  ', ' -- d )\n', '--\n'];
const punctuation = new Set(['(', ')', ',', ';', '.']);

export const newNames = [
  'n1', 'n2', 'a', 'b', 'T', '"q n"', '"q""n"', '[b k]', '`t k`', "'s t'", 'é', '"order"', 'order', '"n1"', '[a]', 'sqlite_n',
  '"x.y"',
];

export const constraintNames = ['c1', 'C1', '"c 2"', '[c3]', "'c4'", `"c'5"`];

export const columnTypes = [
  [], ['INT'], ['INTEGER'], ['TEXT'], ['"odd type"', '(', '1', ',', '2', ')'], ['REAL'], ['ANY'],
];

export const quoteName = (name) => `"${name.replaceAll('"', '""')}"`;

const quotings = [
  quoteName,
  (name) => `\`${name.replaceAll('`', '``')}\``,
  (name) => (name.includes(']') ? quoteName(name) : `[${name}]`),
];

export const writeName = (random, name) =>
{
  const [quote] = quotings;

  if (/^[a-z_]\w*$/iu.test(name) && random.pickBelow(3) > 0)
  {
    return name;
  }

  return random.pickBelow(2) === 0 ? quote(name) : random.pickFrom(quotings)(name);
};

export const writeObject = (random, object) =>
{
  const name = writeName(random, object.name);

  return random.pickBelow(3) === 0 ? [object.database, '.', name] : [name];
};

export const listTokens = (items) =>
{
  return items.flatMap((item, i) => (i === 0 ? [item] : [',', item])).flat();
};

const writeBlank = (random, choices, isNeeded) =>
{
  return isNeeded || random.pickBelow(2) === 0 ? random.pickFrom(choices) : '';
};

// The text of a statement. A line that ends in a statement with a semicolon inside would end it for the shell, so such a
// statement stands on one line.
export const writeTokens = (random, tokens) =>
{
  const isPlain = random.pickBelow(3) === 0;
  const oddBlanks = tokens.includes(';') ? blanks : [...blanks, ...lineBlanks];
  const choices = isPlain ? plainBlanks : oddBlanks;
  const parts = tokens.map((token, i) =>
  {
    const isNeeded = i > 0 && !punctuation.has(token) && !punctuation.has(tokens[i - 1]);

    return i === 0 ? token : `${writeBlank(random, choices, isNeeded)}${token}`;
  });

  return `${parts.join('')}${isPlain ? '' : writeBlank(random, ['', ' ', ' /* end */', ' /* open'], true)}`;
};
