# Changelog

What changed for a user of `rattlebell__sqlite_format` in each release, the newest first.

## 0.1.1

### Features

- convert texts between the encodings of a database (#21)
- make a value of each type a program binds (#52)
  - `Value::from` takes the integers that an `i64` always holds, a `bool`, an `f64`, texts, bytes, and an `Option` of any
    of these.
  - The `Default` of `NewDatabase` is what SQLite starts with: pages of 4096 bytes, UTF-8, and no auto-vacuum.

## 0.1.0

### Features

- add the package rattlebell__sqlite_format (#3)
