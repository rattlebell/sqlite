// Turns what Lemon and mkkeywordhash wrote into the two files of sqlite_syntax: write-grammar.mjs <version> <folder with
// the C> <folder for the Rattle>. scripts/write-grammar.sh runs it.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { formatRules } from './format-rules.mjs';
import { formatTables } from './format-tables.mjs';
import { readKeywords, readPrecedences, readRuleNames, readTokenNumbers, readUnusedRuleNumbers } from './read-parser.mjs';
import { readRules } from './read-rules.mjs';

const formatRuleName = (rule) =>
{
  return [rule.name, '::=', ...rule.symbols.map((symbol) => symbol.name)].join(' ');
};

// The rules of the grammar in the order of their numbers, which are Lemon's.
const numberRules = (rules, parser) =>
{
  const rulesByName = new Map(rules.map((rule) => [formatRuleName(rule), rule]));
  const unusedRuleNumbers = readUnusedRuleNumbers(parser);

  return readRuleNames(parser).map((name, number) =>
  {
    const rule = rulesByName.get(name);

    if (rule === undefined)
    {
      throw new Error(`the grammar has no rule "${name}"`);
    }

    return {
      ...rule,
      number: number,
      isUsed: !unusedRuleNumbers.has(number),
      isOptimizedOut: unusedRuleNumbers.get(number) === true,
    };
  });
};

const [version, sourceFolder, targetFolder] = process.argv.slice(2);
const [grammar, header, parser, report, keywordHash] = await Promise.all(
  ['grammar.y', 'parse.h', 'parse.c', 'parse.out', 'keywordhash.h'].map((name) => readFile(join(sourceFolder, name), 'utf8')),
);
const rules = numberRules(readRules(grammar), parser);
await writeFile(join(targetFolder, 'grammar.rt'), formatTables({
  version: version,
  parser: parser,
  tokenNumbers: readTokenNumbers(header),
  keywords: readKeywords(keywordHash),
  precedences: readPrecedences(report),
  rules: rules,
}));
await writeFile(join(targetFolder, 'rules.rt'), formatRules({ version: version, rules: rules }));
