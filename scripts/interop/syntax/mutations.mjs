// Statements made out of others by changes a seed repeats. A statement is a string of bytes, as questions.mjs has it.

// Blanks and comments are tokens too, so that the tokens joined are the statement.
const tokenPattern = new RegExp(
  [
    /\s+|--[^\n]*|\/\*[^]*?\*\//u,
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]/u,
    /[\w$\u0080-\u00ff]+/u,
    /->>|->|<<|>>|<=|>=|<>|!=|==|\|\||[^]/u,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
  'gu',
);

const cutTokens = (statement) =>
{
  return statement.match(tokenPattern);
};

// What the mutations take from: the tokens of each statement, and every token there is, once.
export const createMutationSource = (statements) =>
{
  const tokenLists = statements.map(cutTokens);

  return { tokenLists: tokenLists, tokens: [...new Set(tokenLists.flat())] };
};

// The source of the mutations of these statements alone, which take their tokens from all of source.
export const narrowMutationSource = (source, statements) =>
{
  return { tokenLists: statements.map(cutTokens), tokens: source.tokens };
};

const dropToken = (random, tokens) =>
{
  return tokens.toSpliced(random.pickBelow(tokens.length), 1);
};

const doubleToken = (random, tokens) =>
{
  const place = random.pickBelow(tokens.length);

  return tokens.toSpliced(place, 0, tokens[place], ' ');
};

const swapTokens = (random, tokens) =>
{
  const left = random.pickBelow(tokens.length);
  const right = random.pickBelow(tokens.length);

  return tokens.with(left, tokens[right]).with(right, tokens[left]);
};

const replaceToken = (random, tokens, source) =>
{
  return tokens.with(random.pickBelow(tokens.length), random.pickFrom(source.tokens));
};

const isWord = (token) =>
{
  return /^[\w$\u0080-\u00ff]/u.test(token);
};

// A word for a word and a mark for a mark, which leaves a sound statement more often than any other token does.
const exchangeToken = (random, tokens, source) =>
{
  const place = random.pickBelow(tokens.length);
  const token = random.pickFrom(source.tokens);

  return isWord(token) === isWord(tokens[place]) ? tokens.with(place, token) : tokens;
};

const insertToken = (random, tokens, source) =>
{
  return tokens.toSpliced(random.pickBelow(tokens.length + 1), 0, ' ', random.pickFrom(source.tokens), ' ');
};

const parenthesizeTokens = (random, tokens) =>
{
  const start = random.pickBelow(tokens.length);
  const count = 1 + random.pickBelow(12);

  return tokens.toSpliced(start, count, '(', ...tokens.slice(start, start + count), ')');
};

const spliceStatements = (random, tokens, source) =>
{
  const otherTokens = random.pickFrom(source.tokenLists);

  return [
    ...tokens.slice(0, random.pickBelow(tokens.length + 1)),
    ...otherTokens.slice(random.pickBelow(otherTokens.length)),
  ];
};

// Goes on in the other statement behind a token both have, so that the grammar often takes what comes out.
const spliceAtSharedToken = (random, tokens, source) =>
{
  const place = random.pickBelow(tokens.length);
  const otherTokens = random.pickFrom(source.tokenLists);
  const otherPlace = otherTokens.indexOf(tokens[place]);

  return otherPlace === -1 ? tokens : [...tokens.slice(0, place), ...otherTokens.slice(otherPlace)];
};

const cutEnd = (random, tokens) =>
{
  return tokens.slice(0, random.pickBelow(tokens.length));
};

const mutations = [
  dropToken,
  doubleToken,
  swapTokens,
  replaceToken,
  exchangeToken,
  insertToken,
  parenthesizeTokens,
  spliceStatements,
  spliceAtSharedToken,
  cutEnd,
];

// Any byte but a NUL, which ends a text of SQL.
const changeByte = (random, statement) =>
{
  const place = random.pickBelow(statement.length);
  const byte = String.fromCodePoint(1 + random.pickBelow(255));

  return `${statement.slice(0, place)}${byte}${statement.slice(place + 1)}`;
};

// A statement of the source with one to three changes, one in eight with a changed byte too. It can be empty.
export const buildMutatedStatement = (random, source) =>
{
  const changeCount = random.pickFrom([1, 1, 1, 2, 3]);
  let tokens = random.pickFrom(source.tokenLists);

  for (let i = 0; i < changeCount && tokens.length > 0; i += 1)
  {
    tokens = random.pickFrom(mutations)(random, tokens, source);
  }

  const statement = tokens.join('');

  return statement !== '' && random.pickBelow(8) === 0 ? changeByte(random, statement) : statement;
};
