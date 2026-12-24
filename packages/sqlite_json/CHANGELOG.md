# Changelog

What changed for a user of `rattlebell__sqlite_json` in each release, the newest first.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_vm` 0.3.0 and `rattlebell__sqlite_functions` 0.3.0 (#24)
  - The `text` of the `CallError` a function or a table fails with is an `Option<String>`, and `CallError::message`
    gives what to show.

## 0.1.0

### Features

- add the package rattlebell__sqlite_json (#18)
