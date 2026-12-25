// The rules of CONTRIBUTING.md that no compiler holds, and the column "Builds on" of the README.

import { findNestedBlockEnd } from '../text/nested-block.mjs';
import { parseMarkdownTable } from './markdown-table.mjs';

const UNCONFINED_FILE_PATH = 'packages/sqlite_vfs/src/linux.rt';
const PROOF_FILE_PATH = 'packages/sqlite_vfs/proofs/Lib.antt';
const SCHEMA_READING_FILE_PATH = 'packages/sqlite_schema/src/reading.rt';
const CRATE_NAME_PREFIX = 'rattlebell__';
const TABLE_NAME_PREFIX = 'sqlite_';

// bell leaves copies of the sources of a package and of its siblings in a folder .rattlebell of the package.
export const isWrittenByBell = (path) =>
{
  return path.split('/').includes('.rattlebell');
};

// The first token of Rattle at a place, as compiler/syntax/src/scan.rt of the language reads it. A word is read whole,
// so the r of a longer name starts no raw string. A quote that closes nothing, as in a lifetime, is a token alone.
const rawStringPattern = /\b(?:r|br|cr)(?<hashes>#*)"[^]*?"\k<hashes>/u;
const stringPattern = /"(?:[^"\\]|\\[^])*"/u;
const characterPattern = /'(?:\\[^](?:[^'\\]|\\[^])*|[^'\\])'/u;
const literalSource = [rawStringPattern, stringPattern, characterPattern].map((pattern) => pattern.source).join('|');
const tokenPattern = new RegExp(
  `(?<comment>//[^\\n]*)|(?<blockStart>/\\*)|(?<literal>${literalSource})|\\w+|[^]`,
  'uy',
);

// Line breaks stay, so a place keeps its line.
const blankText = (text) =>
{
  return text.replaceAll(/[^\n]/gu, ' ');
};

// Block comments nest.
const blockCommentMarks = { pattern: /\/\*|\*\//gu, opening: '/*' };

// A literal keeps its first and its last character, so it does not vanish from between two words.
export const blankCommentsAndLiterals = (source) =>
{
  const parts = [];
  let index = 0;

  while (index < source.length)
  {
    tokenPattern.lastIndex = index;
    const token = tokenPattern.exec(source);
    const text = token[0];
    const blockEnd =
      token.groups.blockStart === undefined ? null : findNestedBlockEnd(source, index, blockCommentMarks);

    if (blockEnd !== null)
    {
      parts.push(blankText(source.slice(index, blockEnd)));
      index = blockEnd;
      continue;
    }

    if (token.groups.comment !== undefined)
    {
      parts.push(blankText(text));
    }
    else if (token.groups.literal !== undefined)
    {
      parts.push(`${text[0]}${blankText(text.slice(1, -1))}${text.at(-1)}`);
    }
    else
    {
      parts.push(text);
    }

    index += text.length;
  }

  return parts.join('');
};

const formatBreach = (rule, place, fault) =>
{
  return `${rule}: ${place}: ${fault}`;
};

const formatPlace = (path, code, index) =>
{
  return `${path}:${code.slice(0, index).split('\n').length}`;
};

const isCoreFile = (path) =>
{
  return /^packages\/[^/]+\/src\/core(?:\.rt$|\/)/u.test(path);
};

// The word crate where it starts a path to another module than these. In pub(crate) it starts none.
const buildOtherModulePattern = (moduleNames) =>
{
  return new RegExp(
    `\\bcrate\\b(?!\\s*::\\s*(?:${moduleNames.join('|')})\\s*::)(?!(?<=\\bpub\\s*\\(\\s*crate)\\s*\\))`,
    'gu',
  );
};

// What most modules of sqlite_planner may name of sqlite_vm: values, and nothing a program is made of.
const plannerValueNames = [
  ...['Affinity', 'BinaryOperator', 'BuildError', 'Comparison', 'ConflictClause', 'ConflictResolution', 'DatabaseId'],
  ...['DatabaseUse', 'TransactionAction', 'apply_affinity', 'cast'],
];

// What the one that runs programs may name of it: how a finished one is run, and nothing one is made of either.
const plannerRunNames =
  ['CallError', 'HostStatement', 'Program', 'Row', 'SqlCompiler', 'StatementId', 'Step', 'TextSettings'];

// The modules of sqlite_planner, each with the others it may name, and with the names of sqlite_vm where these are not
// plannerValueNames. Only write may name all of them, so that a program is made there alone.
const plannerModules = [
  { name: 'access', namedModules: ['error', 'plan'] },
  { name: 'choose', namedModules: ['access', 'depth', 'environment', 'error', 'expression', 'plan'] },
  { name: 'depth', namedModules: ['error'] },
  { name: 'environment', namedModules: ['error'] },
  { name: 'error', namedModules: [] },
  { name: 'expression', namedModules: ['error'] },
  { name: 'nested', namedModules: ['choose', 'environment', 'error', 'write'], vmNames: plannerRunNames },
  { name: 'plan', namedModules: [] },
  { name: 'write', namedModules: ['depth', 'error', 'expression', 'plan'] },
];

// The name of sqlite_vm where none of vmNames alone, or list of them, follows: another name, a glob, a path into a
// module, or another name for the package.
const buildOtherVmNamePattern = (vmNames) =>
{
  const name = `(?:${vmNames.join('|')})\\b`;

  return new RegExp(
    `\\brattlebell__sqlite_vm\\b(?!\\s*::\\s*(?:${name}|\\{\\s*${name}(?:\\s*,\\s*${name})*\\s*,?\\s*\\}))`,
    'gu',
  );
};

// The module of sqlite_planner a file belongs to, null for the root of the package and for a file of another one.
const findPlannerModuleName = (path) =>
{
  const moduleName = /^packages\/sqlite_planner\/src\/(?<name>\w+)(?:\.rt$|\/)/u.exec(path)?.groups.name ?? null;

  return moduleName === 'lib' ? null : moduleName;
};

const plannerEdgeSearches = plannerModules.map((plannerModule) =>
{
  const moduleNames = [plannerModule.name, ...plannerModule.namedModules];

  return {
    rule: 'rule 7',
    isSearchedIn: (path) => findPlannerModuleName(path) === plannerModule.name,
    pattern: buildOtherModulePattern(moduleNames),
    formatFault: () =>
      `${plannerModule.name} of sqlite_planner names crate other than in a path to ${moduleNames.join(', ')}`,
  };
});

const plannerVmSearches = plannerModules
  .filter((plannerModule) => plannerModule.name !== 'write')
  .map(({ name, vmNames = plannerValueNames }) => ({
    rule: 'rule 7',
    isSearchedIn: (path) => findPlannerModuleName(path) === name,
    pattern: buildOtherVmNamePattern(vmNames),
    formatFault: (crateName) =>
      `${name} of sqlite_planner names more of ${crateName} than ${vmNames.join(', ')}, each alone or in one list`,
  }));

// What no code of the files isSearchedIn takes may hold; formatFault takes the text the pattern found.
const sourceSearches = [
  {
    rule: 'rule 1',
    isSearchedIn: (path) => path !== UNCONFINED_FILE_PATH,
    pattern: /\bunconfined\b/gu,
    formatFault: () => `code outside ${UNCONFINED_FILE_PATH} names unconfined`,
  },
  {
    rule: 'rule 3',
    isSearchedIn: () => true,
    pattern: /\bunsafe\b/gu,
    formatFault: () => 'the code is unsafe',
  },
  {
    rule: 'rule 7',
    isSearchedIn: isCoreFile,
    pattern: /\bsuper\b/gu,
    formatFault: () => 'a core file writes super: write the path from crate::core::, and pub(crate) for pub(super)',
  },
  {
    rule: 'rule 7',
    isSearchedIn: isCoreFile,
    pattern: buildOtherModulePattern(['core']),
    formatFault: () => 'a core file names crate other than in a path that starts with crate::core::',
  },
  {
    rule: 'rule 7',
    isSearchedIn: isCoreFile,
    pattern: /\brattlebell__(?!sqlite_format\b)\w+/gu,
    formatFault: (crateName) => `a core file names the package ${crateName}, not rattlebell__sqlite_format alone`,
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) => path.startsWith('packages/'),
    // A path into core, core in a list, and another name for the crate, below which core would not be found.
    pattern: /\brattlebell__\w+\s*(?:as\b|::\s*(?:core\b|\{(?:[^;]*?[\s,{])?(?:core\b|self\s+as\b)))/gu,
    formatFault: () => 'a package reaches the core of another one, which is no part of its API',
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) => path.startsWith('packages/sqlite_schema/src/') && path !== SCHEMA_READING_FILE_PATH,
    pattern: /\brattlebell__sqlite_btree\b/gu,
    formatFault: () => `a file of sqlite_schema beside ${SCHEMA_READING_FILE_PATH} names rattlebell__sqlite_btree`,
  },
  ...plannerEdgeSearches,
  {
    rule: 'rule 7',
    isSearchedIn: (path) =>
    {
      const moduleName = findPlannerModuleName(path);

      return moduleName !== null && plannerModules.every((plannerModule) => plannerModule.name !== moduleName);
    },
    // Once, at the start of the file.
    pattern: /^/gu,
    formatFault: () => 'plannerModules in scripts/rules/package-rules.mjs lacks the module of this file',
  },
  {
    rule: 'rule 7',
    isSearchedIn: (path) => findPlannerModuleName(path) !== null,
    pattern: /\bsuper\b/gu,
    formatFault: () => 'a file of sqlite_planner writes super: write the path from crate::',
  },
  ...plannerVmSearches,
];

// At most one breach, at the first place that is no mod line, no pub use line, and not the hidden public core.
const findRootBreaches = (path, code) =>
{
  const allowedLines =
    /^(?:\s*(?:mod\s+\w+\s*;|#\[doc\(hidden\)\]\s*pub\s+mod\s+core\s*;|pub\s+use\s[\w\s:{},*]+;))*\s*/u.exec(code)[0];

  if (allowedLines.length === code.length)
  {
    return [];
  }

  return [
    formatBreach(
      'rule 1',
      formatPlace(path, code, allowedLines.length),
      'the root holds more than doc comments, mod lines, and pub use lines',
    ),
  ];
};

const findSourceBreaches = (file) =>
{
  const code = blankCommentsAndLiterals(file.text);
  const searchBreaches = sourceSearches
    .filter((search) => search.isSearchedIn(file.path))
    .flatMap((search) =>
      Array.from(code.matchAll(search.pattern), (match) =>
        formatBreach(search.rule, formatPlace(file.path, code, match.index), search.formatFault(match[0])),
      ),
    );

  return [
    ...(/^packages\/[^/]+\/src\/lib\.rt$/u.test(file.path) ? findRootBreaches(file.path, code) : []),
    ...searchBreaches,
  ];
};

const findFileBreaches = (file) =>
{
  if (file.path.endsWith('.rt'))
  {
    return findSourceBreaches(file);
  }

  if (file.path.endsWith('.rs'))
  {
    return [formatBreach('rule 1', file.path, 'a .rs file is in the Rust dialect without naming it: end its name in .rt')];
  }

  if (file.path.endsWith('.antt') && file.path !== PROOF_FILE_PATH)
  {
    return [formatBreach('rule 5', file.path, `a proof file beside ${PROOF_FILE_PATH}`)];
  }

  return [];
};

const refusedManifestKeys = [
  { rule: 'rule 1', key: 'root' },
  { rule: 'rule 3', key: 'unsafeDependencies' },
  { rule: 'rule 5', key: 'proof' },
  { rule: 'rule 6', key: 'minimumReleaseAgeExclude' },
];

const findManifestBreaches = (path, manifest) =>
{
  const keyBreaches = refusedManifestKeys
    .filter((refused) => Object.hasOwn(manifest, refused.key))
    .map((refused) => formatBreach(refused.rule, path, `the manifest has the key ${refused.key}`));

  const dependencyBreaches = Object.keys(manifest.dependencies ?? {})
    .filter((dependency) => !/^rattlebell__sqlite(?:_|$)/u.test(dependency))
    .map((dependency) =>
      formatBreach('rule 3', path, `the manifest depends on ${dependency}, which is no package of this repository`),
    );

  return [...keyBreaches, ...dependencyBreaches];
};

// The rows of the table whose header names the columns "Package" and "Builds on", each with the crate names of its
// cell. Empty for a text without that table.
export const parsePackageTable = (readme) =>
{
  return parseMarkdownTable(readme, ['Package', 'Builds on']).map((row) =>
  {
    const buildsOn = row['Builds on'];

    return {
      packageName: row.Package.replaceAll('`', ''),
      dependencies:
        buildsOn === 'none'
          ? []
          : buildsOn.split(',').map((name) => `${CRATE_NAME_PREFIX}${TABLE_NAME_PREFIX}${name.trim()}`),
    };
  });
};

const formatDependencies = (dependencies) =>
{
  return dependencies.length === 0 ? 'none' : dependencies.toSorted().join(', ');
};

const findTableBreaches = (packageName, manifest, tableRows) =>
{
  const row = tableRows.find((tableRow) => tableRow.packageName === packageName);

  if (row === undefined)
  {
    return [formatBreach('table', 'README.md', `packages/${packageName} has no row in "The parts of the port"`)];
  }

  const tableDependencies = formatDependencies(row.dependencies);
  const manifestDependencies = formatDependencies(Object.keys(manifest.dependencies ?? {}));

  if (tableDependencies === manifestDependencies)
  {
    return [];
  }

  return [
    formatBreach(
      'table',
      'README.md',
      `${packageName} builds on ${tableDependencies}, but its manifest depends on ${manifestDependencies}`,
    ),
  ];
};

const findPackageBreaches = (params) =>
{
  const folderPath = `packages/${params.packageName}`;
  const rootPath = `${folderPath}/src/lib.rt`;
  const manifestPath = `${folderPath}/rattlebell.json`;
  const rootBreaches = params.files.some((file) => file.path === rootPath)
    ? []
    : [formatBreach('rule 1', rootPath, 'the root of the package does not exist')];

  if (params.manifest === null)
  {
    return [...rootBreaches, formatBreach('manifest', manifestPath, 'the file is missing or no JSON object')];
  }

  return [
    ...rootBreaches,
    ...findManifestBreaches(manifestPath, params.manifest),
    ...findTableBreaches(params.packageName, params.manifest, params.tableRows),
  ];
};

// files are those below packages/, each { path, text } with the path from the root of the repository. manifests holds
// one { packageName, manifest } for each folder in packages/, with null for a manifest that is missing or no object.
export const findRuleBreaches = (params) =>
{
  const tableRows = parsePackageTable(params.readme);

  return [
    ...params.files.flatMap(findFileBreaches),
    ...params.manifests.flatMap((entry) =>
      findPackageBreaches({
        packageName: entry.packageName,
        manifest: entry.manifest,
        files: params.files,
        tableRows: tableRows,
      }),
    ),
  ];
};
