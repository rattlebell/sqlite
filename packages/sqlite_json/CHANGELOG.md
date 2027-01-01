# Changelog

What changed for a user of `rattlebell__sqlite_json` in each release, the newest first.

## 0.3.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0, `rattlebell__sqlite_functions` 0.4.0, and `rattlebell__sqlite_vm` 0.4.0
  (#137, #143, #162)
  - The `FunctionRegistry` and the `Module` are those of these versions. A program that names one of the three packages
    itself raises it along, and changes nothing else for this package.

### Features

- prove that the JSONB of a text of JSON has no fault (#174)
- prove that the parser reads JSON exactly (#172)
- prove the check of a hostile blob (#170)
- prove what each escape of a text stands for (#169)
- prove how an element of JSONB is read and written (#168)

### Fixes

- keep the bytes of a damaged character behind a line break as SQLite does (#169)
  - In a text of JSON5 the bytes `EF BF BF BF` behind an escaped line break become `FF BF BF BF`, where they became
    `F7 BF BF BF`.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_vm` 0.3.0 and `rattlebell__sqlite_functions` 0.3.0 (#24)
  - `CallError::text` of the error a function or a table fails with is a method that gives an `Option`, and
    `CallError::message` gives what to show.

### Fixes

- take the deepest JSON on a small stack (#66)
  - No function calls itself for each level of a value, which took up to 512 kB of stack for the 1000 levels a value can
    have. Less than 32 kB are enough now.

## 0.1.0

### Features

- add the package rattlebell__sqlite_json (#18)
