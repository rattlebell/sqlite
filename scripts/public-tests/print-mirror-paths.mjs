import { shortSqllogictestFiles } from './selections.mjs';

// The files of the mirror of sqllogictest that each run takes, one on a line, as a sparse checkout of git takes them.
console.log(shortSqllogictestFiles.map((path) => `/test/${path}`).join('\n'));
