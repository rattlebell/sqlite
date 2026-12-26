# Changelog

What changed for a user of `rattlebell__sqlite_format` in each release, the newest first.

## 0.1.1

### Features

- name the newest format of a schema (#40)
  - `SchemaFormat::NEWEST` is the newest one, and `SchemaFormat::UNSET` that of a database without a table.
  - `Collation::compare_values`, `KeyOrder::columns`, and `Value::nan_as_null` are public.
- convert texts between the encodings of a database (#21)
- make a value of each type a program binds (#52)
  - `Value::from` takes the integers that an `i64` always holds, a `bool`, an `f64`, texts, bytes, and an `Option` of any
    of these.
  - The `Default` of `NewDatabase` is what SQLite starts with: pages of 4096 bytes, UTF-8, and no auto-vacuum.
- bring a value from one encoding into another (#66)
  - `Value::into_encoding` brings a text of UTF-8 into the encoding of a database, and `Value::into_utf8` one of a
    database into UTF-8, without a copy where it is in that already. `Value::byte_count` tells how long a text or a blob
    is.
- plan by the samples of sqlite_stat4 (#68)
  - `KeyOrder::compare_damaged_record` and `read_damaged_value` read a record that can be damaged, such as one of these
    samples, as SQLite does: each fault counts for something, and none is an error.
- let a module declare its table by SQL (#69)
  - The `Default` of `SortDirection` is `Ascending`.
- tell how long a value of a record is by its type (#71)
  - `content_length` gives the bytes of content that a type in the header of a record stands for.
- check the rows of a database against its schema (#64)
  - `RecordLayout` says by the header of a record where each of its values stands, as a `ValuePlace`, without the values.
  - `rowid_of_entry` reads the rowid at the end of an entry of an index.
  - `Varint::MAX_LENGTH` is the number of bytes of the longest varint.

### Fixes

- name the newest format of a schema (#40)
  - `DatabaseHeader::new` leaves the schema format 0, as SQLite does, where it had 4 at once. Whoever makes the first
    table writes the format.

## 0.1.0

### Features

- add the package rattlebell__sqlite_format (#3)
