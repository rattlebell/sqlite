import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Which test files run. The selection of each run is chosen by its time: all files of SQLite, which take seconds, and
// of sqllogictest those that are written by hand with one of each folder that is not. The long selection is every file.

// The lowest folders of index/ and random/ in the mirror of sqllogictest, whose files are all made in one way.
const generatedFolders = [
  ...['1', '10', '100', '1000'].map((size) => `index/between/${size}`),
  ...['10', '100', '1000'].map((size) => `index/commute/${size}`),
  ...['1', '10', '100', '1000', '10000'].map((size) => `index/delete/${size}`),
  ...['10', '100', '1000'].map((size) => `index/in/${size}`),
  ...['10', '100', '1000'].map((size) => `index/orderby/${size}`),
  ...['10', '100', '1000'].map((size) => `index/orderby_nosort/${size}`),
  ...['10', '100', '1000'].map((size) => `index/random/${size}`),
  ...['10', '100', '1000', '10000'].map((size) => `index/view/${size}`),
  ...['aggregates', 'expr', 'groupby', 'select'].map((topic) => `random/${topic}`),
];

const toGeneratedFile = (folder) =>
{
  // The first file of this folder is empty.
  return `${folder}/slt_good_${folder === 'index/view/10' ? 1 : 0}.test`;
};

const evidenceTopics = [
  'in1', 'in2', 'slt_lang_aggfunc', 'slt_lang_createtrigger', 'slt_lang_createview', 'slt_lang_dropindex',
  'slt_lang_droptable', 'slt_lang_droptrigger', 'slt_lang_dropview', 'slt_lang_reindex', 'slt_lang_replace',
  'slt_lang_update',
];

// The files of sqllogictest that each run takes, below the folder test of the mirror.
export const shortSqllogictestFiles = [
  ...evidenceTopics.map((topic) => `evidence/${topic}.test`),
  ...['select1', 'select2', 'select3', 'select4', 'select5'].map((name) => `${name}.test`),
  ...generatedFolders.map(toGeneratedFile),
];

const findTestFiles = async (folder) =>
{
  const paths = await readdir(folder, { recursive: true });

  return paths.filter((path) => path.endsWith('.test')).toSorted();
};

const toFile = (format, folder, path) =>
{
  return {
    // The name of the format, since two files of the two folders can have one path.
    name: `${format}/${path}`,
    format: format,
    loadText: () => readFile(join(folder, path), 'utf8'),
  };
};

// The files of a selection, each with the keys of a file of runner.mjs but for its text, which loadText gives.
export const findSelectedFiles = async ({ mirrorFolder, sqliteTestFolder, isLong }) =>
{
  const sqllogictestFiles = isLong ? await findTestFiles(mirrorFolder) : shortSqllogictestFiles;

  return [
    ...sqllogictestFiles.map((path) => toFile('sqllogictest', mirrorFolder, path)),
    ...(await findTestFiles(sqliteTestFolder)).map((path) => toFile('sqlite', sqliteTestFolder, path)),
  ];
};
