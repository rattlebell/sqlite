// Reads the C that Lemon and mkkeywordhash write.

const findOnly = (source, pattern, description) =>
{
  const matches = [...source.matchAll(pattern)];

  if (matches.length !== 1)
  {
    throw new Error(`${matches.length} places give ${description}, not one`);
  }

  return matches[0][1];
};

export const readDefinedNumber = (source, name) =>
{
  return Number(findOnly(source, new RegExp(`^#define ${name} +\\(?(-?\\d+)\\)?$`, 'gmu'), name));
};

export const readArray = (source, name) =>
{
  const body = findOnly(source, new RegExp(`^static const [\\w ]+\\b${name}\\[\\w*\\] = \\{([^}]*)\\};`, 'gmu'), name);

  return body
    .replaceAll(/\/\*.*?\*\//gu, '')
    .split(',')
    .map((element) => element.trim())
    .filter((element) => element !== '');
};

export const readTokenNumbers = (header) =>
{
  return new Map([...header.matchAll(/^#define TK_(\w+) +(\d+)$/gmu)].map((match) => [match[1], Number(match[2])]));
};

// The name of each rule by its number, such as "expr ::= expr OR expr".
export const readRuleNames = (parser) =>
{
  const names = [...parser.matchAll(/^ \/\* +\d+ \*\/ "(\w+ ::=.*)",$/gmu)].map((match) => match[1]);

  if (names.length !== readDefinedNumber(parser, 'YYNRULE'))
  {
    throw new Error(`${names.length} rules have a name`);
  }

  return names;
};

// The number of each rule the parser never reduces by. The value of one that is optimized out takes the place of what the
// rule would give.
export const readUnusedRuleNumbers = (parser) =>
{
  const marks = parser.matchAll(/^ +\/\* \((\d+)\) .* \((OPTIMIZED OUT|NEVER REDUCES)\) \*\//gmu);

  return new Map([...marks].map((mark) => [Number(mark[1]), mark[2] === 'OPTIMIZED OUT']));
};

export const readKeywords = (keywordHash) =>
{
  const text = readArray(keywordHash, 'zKWText')
    .map((letter) => letter.slice(1, -1))
    .join('');
  const lengths = readArray(keywordHash, 'aKWLen').map(Number);
  const offsets = readArray(keywordHash, 'aKWOffset').map(Number);
  const kinds = readArray(keywordHash, 'aKWCode').map((code) => code.replace(/^TK_/u, ''));

  // Entry 0 of each array stands for no keyword.
  return lengths
    .map((length, i) => ({ word: text.slice(offsets[i], offsets[i] + length), kind: kinds[i] }))
    .slice(1)
    .sort((left, right) => (left.word < right.word ? -1 : 1));
};

// The precedence of each token that has one, from the report of Lemon.
export const readPrecedences = (report) =>
{
  return [...report.matchAll(/^ +\d+: (\w+) \(precedence=(\d+)\)$/gmu)]
    .map((match) => ({ kind: match[1], precedence: Number(match[2]) }));
};
