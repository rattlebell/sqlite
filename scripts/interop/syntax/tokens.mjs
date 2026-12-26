// The tokens of a statement, close to how the tokenizer of SQLite cuts them. A number with a point is three of them.

// Blanks and comments are tokens too, so that the tokens joined are the statement.
const tokenPattern = new RegExp(
  [
    /\s+|--[^\n]*|\/\*[^]*?(?:\*\/|$)/u,
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]/u,
    /[\w$\u0080-\u00ff]+/u,
    /->>|->|<<|>>|<=|>=|<>|!=|==|\|\||[^]/u,
  ]
    .map((pattern) => pattern.source)
    .join('|'),
  'gu',
);

export const cutTokens = (statement) =>
{
  return statement.match(tokenPattern) ?? [];
};

export const isComment = (token) => /^(?:--|\/\*)/u.test(token);

// Whether a token is a string or a name in one of the four quotes. One that nothing closes is a mark alone.
export const isQuoted = (token) => /^['"`[][^]/u.test(token);

// The tokens without blanks and comments, in lower case, for a rule that asks what stands where.
export const cutPlainTokens = (statement) =>
{
  return cutTokens(statement)
    .filter((token) => !isComment(token) && !/^\s/u.test(token))
    .map((token) => token.toLowerCase());
};

// The tokens between the parenthesis at start and the one that closes it, or up to the end where none does.
export const cutGroup = (tokens, start) =>
{
  let depth = 0;

  for (let i = start; i < tokens.length; i += 1)
  {
    depth += { '(': 1, ')': -1 }[tokens[i]] ?? 0;

    if (depth === 0)
    {
      return tokens.slice(start + 1, i);
    }
  }

  return tokens.slice(start + 1);
};
