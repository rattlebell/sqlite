import { cutGroup, cutPlainTokens } from '../syntax/tokens.mjs';
import { judgePreparation } from './refusals.mjs';

// What the answers of sqlite3 and of the package about a statement may differ in, as the README of sqlite_schema states
// it. The texts are { schemaText, statement }, and an access is a line of the authorizer of the shell. The rules read
// tokens and no tree, and the shell does not say which query an access belongs to. So they tell which tables and
// functions a difference can be about, but where both a query that is passed over and another one ask for the same
// access, they cannot tell the two apart.

const HIGHEST_INTEGER = 2 ** 31 - 1;

const queryPattern = /^SELECT /u;
const quickCheckPattern = /^PRAGMA 'quick_check' /su;
const functionPattern = /^FUNCTION NULL '(?<name>.*)' NULL \S+$/su;
const unreadSourcePattern = /^READ '(?<name>.*)' '' \S+ \S+$/su;
const unreadArgumentsPattern = /^'(?<name>.*)' is not a function$/su;
const bigNumberPattern = /^hex literal too big: -?(?<literal>.*)$/su;
const raiseFault = 'RAISE() may only be used within a trigger-program';
const unneededValuePattern = new RegExp(
  `^(?:${[
    'row value misused',
    String.raw`sub-select returns \d+ columns - expected \d+`,
    'hex literal too big: .*',
    String.raw`misuse of aggregate: .*\(\)`,
    'no such collation sequence: .*',
  ].join('|')})$`,
  'su',
);

export const isOfUnneededValue = (message) => unneededValuePattern.test(message);

// What stands before an expression and behind one, where it is no part of a larger one. Not the = of an UPDATE, which
// looks like a comparison, except right behind SET and one name.
const expressionStarts = new Set([
  '(', ',', 'all', 'by', 'case', 'distinct', 'else', 'having', 'limit', 'offset', 'on', 'returning', 'select', 'set',
  'then', 'when', 'where',
]);
const expressionEnds = new Set([
  undefined, ')', ',', ';', 'as', 'asc', 'desc', 'else', 'end', 'except', 'from', 'group', 'having', 'intersect', 'limit',
  'nulls', 'offset', 'order', 'returning', 'then', 'union', 'when', 'where', 'window',
]);

const toName = (token) =>
{
  return /^["'`[]/u.test(token) ? token.slice(1, -1) : token;
};

const hasName = (tokens, name) =>
{
  return tokens.some((token) => toName(token) === name.toLowerCase());
};

const dropExplain = (tokens) =>
{
  if (tokens[0] !== 'explain')
  {
    return tokens;
  }

  return tokens.slice(tokens[1] === 'query' ? 3 : 1);
};

const includeParentheses = (tokens, { start, end }) =>
{
  let depth = 0;

  while (tokens[start - depth - 1] === '(' && tokens[end + depth] === ')')
  {
    depth += 1;
  }

  return { start: start - depth, end: end + depth };
};

// The whole expression around an operand of an OR, which binds weaker than every other operator.
const widenToExpression = (tokens, operand) =>
{
  let { start, end } = operand;

  for (let depth = 0; start > 0 && (depth > 0 || !expressionStarts.has(tokens[start - 1])); start -= 1)
  {
    depth += { ')': 1, '(': -1 }[tokens[start - 1]] ?? 0;
  }

  for (let depth = 0; end < tokens.length && (depth > 0 || !expressionEnds.has(tokens[end])); end += 1)
  {
    depth += { '(': 1, ')': -1 }[tokens[end]] ?? 0;
  }

  return { start: start, end: end };
};

const isWholeOperand = (tokens, { start, end }) =>
{
  const [before, behind] = [tokens[start - 1], tokens[end]];
  const isAssigned = before === '=' && tokens[start - 3] === 'set';

  return (
    (before === 'or' || isAssigned || expressionStarts.has(before)) && (behind === 'or' || expressionEnds.has(behind))
  );
};

// The tokens of the OR that the number or the TRUE at place settles, and of each one that this settles in turn. None
// where the number is a part of an operand, as in a = 5 OR b.
const cutSettledOr = (tokens, place) =>
{
  let settled = { start: place, end: place };

  for (let operand = { start: place, end: place + 1 }; ; operand = settled)
  {
    operand = includeParentheses(tokens, operand);
    const expression = isWholeOperand(tokens, operand) ? widenToExpression(tokens, operand) : operand;

    if (expression.start === operand.start && expression.end === operand.end)
    {
      return tokens.slice(settled.start, settled.end);
    }

    settled = expression;
  }
};

const isAlwaysTrue = (token) =>
{
  const isInteger = /^(?:\d+|0x[\da-f]+)$/u.test(token);

  return token === 'true' || (isInteger && Number(token) > 0 && Number(token) <= HIGHEST_INTEGER);
};

// sqlite3ExprSimplifiedAndOr in expr.c drops the other operands of an OR beside a TRUE or an integer of 32 bits that is
// not 0, and so sqlite3 asks for no query in them.
const isInSettledOr = (tokens, access) =>
{
  const { name } = unreadSourcePattern.exec(access)?.groups ?? {};
  const hasQuery = (settled) => settled.includes('select') || settled.includes('values');

  return tokens
    .flatMap((token, place) => (isAlwaysTrue(token) ? [cutSettledOr(tokens, place)] : []))
    .some((settled) => hasQuery(settled) && (name === undefined || hasName(settled, name)));
};

// The table of a query that only names columns of one, or null.
const findPlainSource = (query) =>
{
  const fromPlace = query.indexOf('from');
  const columns = query.slice(0, fromPlace);
  const source = query.slice(fromPlace + 1);
  const [name, ...alias] = source[1] === '.' ? source.slice(2) : source;
  const isPlain =
    fromPlace > 0 &&
    !columns.includes('distinct') &&
    columns.every((token) => /^[\p{L}_"`[.,*]/u.test(token)) &&
    alias.length <= (alias[0] === 'as' ? 2 : 1);

  return isPlain ? name : null;
};

// Where the right side of IN only names columns of a table, isCandidateForInOpt in expr.c lets sqlite3 look for the member
// in the table itself or in its index, and then it asks for no such query. Whether it does so depends on the indexes and
// the affinities, which the tokens do not tell.
const isOfMemberQuery = (tokens, access) =>
{
  const { name } = unreadSourcePattern.exec(access)?.groups ?? {};

  return tokens
    .flatMap((token, i) =>
      token === 'in' && tokens[i + 1] === '(' && tokens[i + 2] === 'select' ? [cutGroup(tokens, i + 1).slice(1)] : [],
    )
    .map(findPlainSource)
    .some((source) => source !== null && (name === undefined || hasName([source], name)));
};

// The parser computes a constant row of VALUES behind the first one before anybody is asked for its functions.
const isInFurtherRow = (tokens, functionName) =>
{
  return tokens.some((token, valuesPlace) =>
  {
    if (token !== 'values' || tokens[valuesPlace + 1] !== '(')
    {
      return false;
    }

    let place = valuesPlace + 1 + cutGroup(tokens, valuesPlace + 1).length + 2;

    while (tokens[place] === ',' && tokens[place + 1] === '(')
    {
      const row = cutGroup(tokens, place + 1);

      if (!row.includes('select') && hasName(row, functionName))
      {
        return true;
      }

      place += row.length + 3;
    }

    return false;
  });
};

// sqlite3 asks for the functions in the DEFAULT of a column that is read. Which columns a statement reads behind a view or
// a * is not in its text, so this looks at the DEFAULT of every column.
const isInDefault = (schemaText, functionName) =>
{
  const tokens = cutPlainTokens(schemaText);

  return tokens.some(
    (token, i) => token === 'default' && tokens[i + 1] === '(' && hasName(cutGroup(tokens, i + 1), functionName),
  );
};

// Of a query that reads another one, the planner of sqlite3 drops columns nobody needs, and then asks for a source that is
// read no more. So the other program asks for a column of the same table, or for the query that a view or a common table
// stands for. The access of a column has the name the table has in the schema, and the one of the source that of the
// statement.
const isOfDroppedColumns = (access, otherAccesses, queryCount) =>
{
  const { name } = unreadSourcePattern.exec(access)?.groups ?? {};

  if (name === undefined || queryCount < 2)
  {
    return false;
  }

  const writtenName = name.toLowerCase();
  const ownName = writtenName.replace(/^sqlite_(temp_)?schema$/u, 'sqlite_$1master');

  return otherAccesses.some((other) =>
  {
    const text = other.toLowerCase();

    return queryPattern.test(other)
      ? text.endsWith(` '${writtenName}'`)
      : text.startsWith(`read '${ownName}' '`) && !unreadSourcePattern.test(other);
  });
};

const isPassedOverBySqlite = (tokens, access) =>
{
  // The check of all rows that ADD COLUMN needs begins only as the statement runs, which it does not behind EXPLAIN.
  if (quickCheckPattern.test(access))
  {
    return dropExplain(tokens)[0] === 'alter' && tokens.includes('add');
  }

  if (queryPattern.test(access) || unreadSourcePattern.test(access))
  {
    return isInSettledOr(tokens, access) || isOfMemberQuery(tokens, access);
  }

  const { name } = functionPattern.exec(access)?.groups ?? {};

  return name !== undefined && isInFurtherRow(tokens, name);
};

const findAccessDifferences = ({ schemaText, statement }, sqliteAnswer, packageAnswer) =>
{
  const tokens = cutPlainTokens(statement);
  const [heard, asked] = [sqliteAnswer, packageAnswer].map(({ accesses }) => [...new Set(accesses)]);
  // sqlite3 asks for no query it dropped, and the text holds none of a view.
  const queryCount = Math.max(
    sqliteAnswer.accesses.filter((access) => queryPattern.test(access)).length,
    tokens.filter((token) => token === 'select').length,
  );
  const isOfDefault = (access) =>
  {
    const { name } = functionPattern.exec(access)?.groups ?? {};

    return name !== undefined && isInDefault(schemaText, name);
  };
  const heardAlone = heard.filter(
    (access) => !asked.includes(access) && !isOfDroppedColumns(access, asked, queryCount) && !isOfDefault(access),
  );
  const askedAlone = asked.filter(
    (access) =>
      !heard.includes(access) &&
      !isOfDroppedColumns(access, heard, queryCount) &&
      !isPassedOverBySqlite(tokens, access),
  );

  return [
    ...heardAlone.map((access) => `only sqlite3 asks for ${access}`),
    ...askedAlone.map((access) => `only the package asks for ${access}`),
  ];
};

// Where INSERT copies a whole table, sqlite3 does not look at the arguments behind that.
const isCopyWithArguments = (tokens, message) =>
{
  const { name } = unreadArgumentsPattern.exec(message)?.groups ?? {};

  if (name === undefined || !tokens.some((token) => token === 'insert' || token === 'replace'))
  {
    return false;
  }

  return tokens.some((token, i) =>
  {
    const start = tokens[i + 1] === 'all' ? i + 2 : i + 1;

    return (
      token === 'select' &&
      tokens[start] === '*' &&
      tokens[start + 1] === 'from' &&
      hasName(tokens.slice(start + 2, start + 3), name) &&
      tokens[start + 3] === '('
    );
  });
};

const isRaiseOfView = (schemaText) =>
{
  return cutPlainTokens(schemaText)
    .join(' ')
    .split('create ')
    .some((creation) => /^(?:temp\w* )?view .*\braise \(/su.test(creation));
};

// sqlite3 finds some faults once it writes the program for a value, which it does not for one that nobody needs: the
// results and the ORDER BY of a query behind EXISTS, a row in a row that a WHERE takes apart, a term of ORDER BY behind a
// key, a column that INSERT names twice, a column of a query or a view that is not read, or a comparison that finds a row
// by its key. Only a planner could tell which value that is, so this goes by the message, and the cases bound how many
// statements it covers.
const isUnseenFault = ({ schemaText, statement }, sqliteAnswer, packageAnswer) =>
{
  if (!sqliteAnswer.isTaken || packageAnswer.isTaken)
  {
    return false;
  }

  const { message } = packageAnswer;

  return (
    isOfUnneededValue(message) ||
    (message === raiseFault && isRaiseOfView(schemaText)) ||
    isCopyWithArguments(cutPlainTokens(statement), message)
  );
};

// sqlite3 goes on behind some faults, and forgets the place of one once it writes the program of a trigger or of a foreign
// key. And ALTER TABLE reads a new CHECK in a query of its own, where it can find the place.
const isOtherPlace = ({ schemaText, statement }, sqliteAnswer, packageAnswer) =>
{
  if (sqliteAnswer.isTaken || sqliteAnswer.message !== packageAnswer.message)
  {
    return false;
  }

  const [schemaTokens, tokens] = [schemaText, statement].map(cutPlainTokens);
  const hasRowProgram = schemaTokens.includes('trigger') || schemaTokens.includes('foreign_keys');
  const isRowChange = ['insert', 'replace', 'update', 'delete'].some((verb) => tokens.includes(verb));
  const isForgotten = sqliteAnswer.place === '' && hasRowProgram && isRowChange;

  return isForgotten || (dropExplain(tokens)[0] === 'alter' && tokens.includes('add') && tokens.includes('check'));
};

// Of two numbers that are too big sqlite3 names the one it writes last, and the package the first one. Where both are
// written alike, only the place tells them apart.
const isOtherTwin = ({ statement }, sqliteAnswer, packageAnswer) =>
{
  const literal = bigNumberPattern.exec(sqliteAnswer.message ?? '')?.groups.literal.toLowerCase();

  return (
    sqliteAnswer.message === packageAnswer.message &&
    sqliteAnswer.place !== packageAnswer.place &&
    cutPlainTokens(statement).filter((token) => token === literal).length > 1
  );
};

// The verdict of judgePreparation with the reasons, or 'unseen fault' for a fault in a value nobody needs, which only the
// package finds.
export const judgeStatementAnswers = (plannerRefusals, texts, sqliteAnswer, packageAnswer) =>
{
  if (isUnseenFault(texts, sqliteAnswer, packageAnswer))
  {
    return { verdict: 'unseen fault', reasons: ['only the package refuses it'] };
  }

  if (isOtherTwin(texts, sqliteAnswer, packageAnswer))
  {
    return { verdict: 'refused for another fault', reasons: ['the places of the error differ'] };
  }

  if (isOtherPlace(texts, sqliteAnswer, packageAnswer))
  {
    return { verdict: 'refused', reasons: [] };
  }

  const { verdict, reasons } = judgePreparation(plannerRefusals, sqliteAnswer, packageAnswer);
  const differences = verdict === 'taken' ? findAccessDifferences(texts, sqliteAnswer, packageAnswer) : [];

  return { verdict: differences.length > 0 ? 'fault' : verdict, reasons: [...reasons, ...differences] };
};
