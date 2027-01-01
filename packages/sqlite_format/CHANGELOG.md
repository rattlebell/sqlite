# Changelog

What changed for a user of `rattlebell__sqlite_format` in each release, the newest first.

## 0.3.0

### Breaking changes

- let the header of a page state only what has room on it (#162)
  - The fields of a `PageHeader` read as before, and none can be set any more. Copy them by `*header`, change the copy,
    which is a `PageHeaderFields`, and give it to `PageHeader::with_fields`. It answers the new header, or the error of
    the first field that the page has no room for.
- prove the database header, the freelist, and the pointer map (#143)
  - `WriteVersion::Unknown` holds a `LaterVersion` in place of a `u8`. `WriteVersion::from_number` makes the variant of a
    number, and `LaterVersion::get` gives the number.
- prove the cells and the headers of pages (#137)
  - `PageHeader::put_cell_offset` stands only on a header whose links are checked, as `write_to` does: on one of
    `PageHeader::parse` or `PageHeader::empty`. One of `PageHeader::parse_unlinked` serves reading alone.

### Features

- prove the set of pages and the places of the pointer map (#166)
- prove how a damaged record is read and compared (#160)
- prove the order of values and of keys (#159)
- prove the characters of a text and its encodings (#158)
  - `characters` gives the type `Characters`, which a program can name.
- prove what is found at the start of a text and between its quotes (#157)
- prove how records are written and read (#136)
- prove the numbers, the varint, and the page sizes (#124)
  - `PageNumber`, `PageSize`, and `SchemaFormat` print another text by `Debug`.

### Fixes

- answer a leaf that lies far behind its page with an error (#143)
  - With a `leaf_count` that a program set itself, `FreelistTrunk::leaf` takes any index. Where the place of that one is
    more than a `usize` holds, a debug build panicked and a release build gave another leaf.
- judge a damaged record by its layout as SQLite reads a column (#111)
  - `ValuePlace::read` gives NULL for the reserved types 10 and 11, where it was `RecordError::ReservedType`.
  - `RecordLayout` has no values for a header that states a length of 0, where it was `RecordError::HeaderLength`. A
    header without a type is that error now, where it was a record without values.

## 0.2.0

### Breaking changes

- take a collation of the caller as a closure (#76)
  - `CollatingFunction` is the type of a closure over the two texts in place of a trait with the method `compare`, and
    `Collation::Custom` holds an `Arc<CollatingFunction>`. A struct that had the trait becomes a closure that owns what
    it held.
- leave the encoding open until the first table (#81)
  - `DatabaseHeader::encoding` is gone. In its place `CallerFields` has the new field `encoding` beside `schema_format`,
    an `Option<TextEncoding>`: `None` for the 0 of a database in which no table was made, which was read as UTF-8.
    `write_to` writes it back as 0, and `DatabaseHeader::new` begins with it whatever `NewDatabase::encoding` says, as
    SQLite does. Whoever makes the first table writes the encoding with the format, and whoever reads a file with `None`
    takes the encoding that he would give a new one.
- let the errors grow without breaking a program (#100)
  - `FormatError` is `#[non_exhaustive]`, so a `match` over it needs an arm for the rest.

### Features

- name the newest format of a schema (#40)
  - `SchemaFormat::NEWEST` is the newest one, and `SchemaFormat::UNSET` that of a database without a table.
  - `Collation::compare_values`, `KeyOrder::columns`, and `Value::nan_as_null` are public.
- convert texts between the encodings of a database (#21)
- name what a text begins with, its white space, and its quotes (#43)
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
- check the rows of a database against its schema (#72)
  - `RecordLayout` says by the header of a record where each of its values stands, as a `ValuePlace`, without the values.
  - `rowid_of_entry` reads the rowid at the end of an entry of an index.
  - `leading_integer` reads the number of 32 bits at the start of a text.
  - `Varint::MAX_LENGTH` is the number of bytes of the longest varint.
- change the versions of a database in place (#77)
  - `DatabaseHeader::write_versions_to` writes the version to write and the one to read, and leaves every other byte of
    the header as it is.
- leave the encoding open until the first table (#81)
  - `TextEncoding::number` is public: the number of the encoding in the header.
- say whether a header names wal mode (#94)
  - `DatabaseHeader::names_wal_mode` tells it by the version to read, for whoever compared that with `FormatVersion`.

### Fixes

- name the newest format of a schema (#40)
  - `DatabaseHeader::new` leaves the schema format 0, as SQLite does, where it had 4 at once. Whoever makes the first
    table writes the format.

## 0.1.0

### Features

- add the package rattlebell__sqlite_format (#3)
