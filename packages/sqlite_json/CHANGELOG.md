# Changelog

What changed for a user of `rattlebell__sqlite_json` in each release, the newest first.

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
