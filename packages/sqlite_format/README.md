# @rattlebell/sqlite_format

The [file format of SQLite 3](https://sqlite.org/fileformat2.html) for Rattle: the database header, varints, records
with their key order and collations, the encodings of texts, and the pages of trees, overflow chains, the freelist, and
the pointer map, as functions over bytes and values. It also holds what SQLite looks for in the bytes of a text, such as
white space and quotes: a rule of this kind that more than one package needs stands here, since the core of each may
name this package alone. It does no IO. Bytes that break the format are an `Err`, never a panic, and no error holds
content of a database.

## What is proven

`bell check` proves these claims, which the contracts in `src/` state in the words of `specs/`. The words are written
after the document of the file format, and those on the order of values and the three collations after
[Datatypes In SQLite](https://sqlite.org/datatype3.html). Where these say nothing, on how to read the reserved types of
a record, its header alone, and the rowid of an index entry, on how many cells a page can have and how few bytes one
takes, on a version of 0 and what the header of a new database states, on the start of a text and its quotes, on a text
that is damaged or goes from one encoding to another, on a NUL in a text under `NoCase`, on how a record compares with a
key, and on what a damaged record holds, they follow the function of SQLite that each one names.

- **Numbers.** `get_u16` and `get_u32` return exactly the big-endian number at an offset, or `None` where it runs past
  the end. `put_u16` and `put_u32` write exactly its bytes, leave every other byte as it was, and panic only where the
  number runs past the end.
- **Varints.** `Varint::read` returns exactly the number at the start of any bytes and how many of them it took, or
  `None` where they end before it does. `append` puts the shortest form of a number behind what is there, and
  `length_of` is the length of that form.
- **Pages.** No `PageNumber` is 0, a `PageSize` is a power of two from 512 to 65536, and a `PageGeometry` leaves the
  database at least 480 bytes of each page: the types have no other value. How many bytes of a payload stay in a cell,
  how many pages its overflow chain has, where a page lies in the file, and which one holds the lock bytes follow the
  formulas of the format exactly. So do the flags of a `PageKind`.
- **Records.** `encode_record` writes exactly the header and the content that the format gives for any values and any
  schema format, with the smallest type of each integer. `RecordReader` gives exactly the values of any bytes, and
  behind them the fault that ends it, where there is one. By the header alone, `RecordLayout` does the same with the
  places of the values, and its `header_length` gives exactly the length of the header, or the fault in it.
  `ValuePlace::read` gives exactly the value of a place, and `rowid_of_entry` the rowid of an index entry, or its fault.
- **Pages of a tree.** `PageHeader::parse` gives exactly the header in any bytes, or the first fault: `PageLength` where
  they are fewer than the usable bytes of the page, `PageFlags` for a kind that no page has, `CellCount`,
  `ContentStart`, or `FragmentedBytes` for a number that the page has no room for, and `MissingPage` for a right child
  of 0. A `PageHeader` states only what its page has room for: the type has no other value. `with_fields` gives exactly
  the header of the same page with other fields, or the first of the faults `CellCount`, `ContentStart`,
  `FragmentedBytes`, and `FreeBlock`, the last one for a first free block that two bytes cannot name. `write_to` writes
  exactly its bytes, and panics only where the page ends before its cell pointers begin. `cell_offset` finds a cell only
  inside of the cell content. `free_blocks` gives exactly the free blocks up to the first fault, and ends for every
  damaged page.
- **Cells.** `Cell::parse` gives exactly the parts of the cell in any bytes, or `CellLength` where one runs past the
  usable bytes of the page, or `MissingPage` where a page that the cell names is 0. `NewCell` gives exactly the bytes of
  a new cell and the part of the payload that its overflow chain has to hold.
- **Overflow pages.** `OverflowPage::parse` gives exactly the next page and the content, or `PageLength` where the bytes
  are fewer than the usable ones of the page. `write_to` changes no byte behind the content.
- **The database header.** `DatabaseHeader::parse` gives exactly the header in any bytes, or the first fault, in this
  order: `HeaderLength`, `Magic`, `ReadVersion`, `PayloadFractions`, `PageSize`, `UsableSize`, `SchemaFormat`, and
  `TextEncoding`. `write_to` writes exactly its bytes but for the 20 that the format reserves. A `WriteVersion::Unknown`
  holds only the number of a later version, and a `SchemaFormat` only one from 0 to 4: the types have no other value.
  The header of a new database, what a commit changes, whether the page count is valid, and the modes of the write-ahead
  log and of the auto-vacuum are exactly those of the format.
- **The freelist.** `FreelistTrunk::parse` gives exactly the head of the trunk in any bytes, or `PageLength` where they
  are fewer than the usable bytes of the page, or `TrunkLeafCount` for more leaves than fit on it. `leaf` gives exactly
  the leaf of an index, or `TrunkLeafIndex` where the trunk has none, `PageLength` where it lies behind the bytes, or
  `MissingPage` where it is 0. `add_leaf` and `take_leaf` change the trunk and its page by exactly the one leaf, and
  change nothing where they answer `false` or an `Err`.
- **The pointer map.** `map_page_for` gives exactly the map page of a page, also around the lock bytes.
  `PointerMapEntry::read` gives exactly the entry of a page in any bytes, or `PointerMapPage` for a page that has none,
  `PageLength` where the bytes are fewer than the usable ones of the map page, and `PointerMapKind` or
  `PointerMapParent` for an entry that the format does not have. `write_to` writes exactly the 5 bytes of one.
- **Sets of pages.** A `PageSet` is the set that its calls make: `new` holds no page, `insert` adds exactly the one page
  and answers whether it is new, `contains` holds for exactly the pages that were added, and `len` is how many they are.
  Each of them is total for every page, also one out of a damaged file. The pages stand in ascending order, and each is
  a number from 1 to 2^32 - 1: the type has no other value. A set keeps one bit for each page, in blocks of 32768 pages.
  It never has more than 131072 blocks, whose list takes about 3 MiB, and each block is empty or has all of its 4 KiB.
  What a `Vec` keeps in reserve comes on top, and no contract counts it.
- **The start of a text and its quotes.** For any bytes, `until_nul` gives exactly what stands before the first NUL of a
  text, or all of it without one, `without_leading_spaces` what stands behind the white space at its start, and
  `without_start` what stands behind a given start, or `None` for a text that does not begin with it, which `begins_with`
  tells. `leading_integer` gives exactly the integer that a text begins with, to the base 10 or, behind a `0x` with no
  sign before it, to the base 16, or `None` where there is none or 32 bits with a sign do not hold it. `unquote` gives
  exactly what the quotes at the start of a text hold and how many bytes they take, or `None` where no quote opens.
  `in_quotes` gives exactly the quoted text, and `closing_quote` exactly the quote that closes what a quote opens.
  `is_space`, `is_name_byte`, and `is_quote` hold for exactly the bytes that SQLite takes for one.
- **The characters of a text and its encodings.** For any bytes, whole UTF-8 or damaged, `read_character` and
  `decode_character` give exactly the first character, as the function of SQLite that each one names reads it, and how
  many bytes it takes, or `None` for an empty text. `characters` gives exactly each character that `read_character`
  reads, with its bytes. `count_characters` gives exactly how many characters `length` counts, `split_at_character` the
  first of these and what stands behind them, and `first_characters_and_tails` the first of those that `%j` counts. To
  these three a NUL is a character like any other, while SQLite ends the text there, so they give its answer for a text
  that `until_nul` cut first. `is_tail_byte` holds for exactly the bytes that go on with a character, which
  `tail_length` counts at the start of a text and `count_tail_bytes` in all of it. `append_character` writes exactly the
  bytes of a code, also of one that is no character. `to_utf8` and `from_utf8` give exactly the text in the other
  encoding, and `encoded_length` exactly the length of what `from_utf8` gives.
- **Values.** `to_value` and `as_value_ref` give the same value, `nan_as_null` changes a NaN alone, and `into_encoding`
  and `into_utf8` a text alone, to exactly what `from_utf8` and `to_utf8` give. `Value::from` gives exactly the value of
  each content it takes, and `byte_count` exactly the length of a text or a blob.
- **The order of values and of keys.** Under the collations `Binary`, `NoCase`, and `RTrim`, `compare_values` gives
  exactly the order of any two values, an integer and a real by their exact numbers, and `compare_record` exactly how
  any bytes order against the values of a search, or the first fault before the column that decides. Under a
  `Collation::Custom` the contracts say nothing, since a function of the caller may panic or never end. `KeyOrder::new`
  holds exactly the columns and the encoding that it is given, `columns` gives these columns, and `column_count` how
  many they are.
- **Records that can be damaged.** `read_damaged_value` gives exactly the value of a column in any bytes, or `None`
  where the record ends or a fault stands before the end of that value. Under the same three collations
  `compare_damaged_record` gives exactly the order that SQLite makes of any bytes.

Some of these panic, and only where their contract says so: each `write_…` and `put_…`, `add_leaf`, and `take_leaf` for
a write past the end of the page or a number that does not fit into its bytes, `CellPayload::local_range` for an end
that no `usize` holds, and `encode_record` for a text or a blob from 2^63 - 6 bytes on, whose type is no number of 64
bits. All the others are total: they never panic and always end, so a `#[total]` caller can call them. A comparison is
total only under the three collations above. Each error is the one that the contract names, with what it holds.

`lemmas/Laws.antt` holds what follows for the proofs of a caller, who imports it from
`Rattle.rattlebell__sqlite_format.specs.Lemmas.Laws`:

- A number and a varint read back as they were written, every number of 64 bits among them. A varint takes 1 to 9 bytes,
  and no bytes that read as its number are fewer. One that is read takes at least one byte, and none behind the end.
- A write changes neither how many bytes a page has nor any byte or number beside its own.
- The flags of a `PageKind` read back as that kind, and no other byte reads as a kind.
- A cell holds at most the X bytes of its payload that the format allows, and at least M of one that spills. The
  overflow chain has room for the rest, and no page more than that takes.
- The sizes of a page are the powers of two from 512 to 65536, and no others. A page ends before each later one begins,
  and the lock-byte page begins at the byte 1073741824 for every page size.
- The header of a database, the header of a page, a cell pointer, a free block, a cell, an overflow page, the head of a
  trunk, and an entry of the pointer map read back as they were written, also where the pages that a header or a cell
  names have to be pages. What stays of a payload in its cell stands where the cell says. An overflow page that was read
  stays as it was where that is written to it again.
- No cell reaches behind the usable bytes of its page, whatever these are, and no entry of the pointer map does. A cell
  offset that `cell_offset` gives leaves room there for the 4 bytes that the least cell takes.
- The free blocks of any bytes lie one behind the other in the cell content, each with at least 4 bytes and at least 4
  more up to the next one. So n bytes of cell content hold at most (n + 4) / 8 of them, and at most one fault stands
  behind them all. Blocks that lie so read back as they were written, all of them in their order.
- A key that moves between a leaf and an interior page of an index has the bytes that a new one has there.
- A leaf that is written to a trunk, as `add_leaf` does at its end and `take_leaf` in the place of the one that leaves,
  reads back from there, and every other leaf stays.
- A page of the pointer map is neither the first page nor the one of the lock bytes, is its own map page, and has no
  entry, nor has the first page. No two pages share a byte of their entries, and a write leaves the entry of every other
  page of that map page. The page of the lock bytes has no entry where its map page would stand there and so moves
  behind it. Elsewhere `PointerMapEntry::read` and `write_to` take it as any other page, and it is for the caller not to
  ask for it.
- An insertion into a `PageSet` adds one to `len` exactly where the page is new.
- After a commit the header states the pages that the commit leaves.
- A record reads back as the values it was written from, but for a NaN, which is NULL in it, where each of its types and
  the length of its header are numbers of 64 bits. That length counts itself.
- A text comes back out of its quotes, whatever stands behind them but a second quote that closes. What `unquote` takes
  is at least one byte, and none behind the end of the text.
- The bytes that pass a test at the start of a text are the beginning of that text of just that length.
- What stands before the first NUL of a text holds none, and is the whole text or has a NUL directly behind it.
- The characters of a text, one behind the other, are the text, whatever it holds, and so are the two parts of
  `split_at_character`. Each character takes at least one byte, and none behind the end of the text, and one that
  `decode_character` reads takes at most 4. A text has no more bytes of tails than bytes.
- A character reads back as it was written where no byte of a tail stands behind it. The characters of whole UTF-8 are
  those of the standard, and such a text comes back out of each encoding.
- The order of texts under each of the three collations, that of values, and that of keys are total orders. Two texts
  that differ may be equal under `NoCase` and `RTrim`, such as `a` and `A` or `a` with and without a blank behind it, and
  two values or keys under each collation, such as the integer 1 and the real 1.0.
- In a sorted list of keys those that are less than the wanted values come first, and those that are greater last, for
  each `on_prefix`, so a binary search finds its place. A record that reads as a key compares as the key does, where the
  key has a value for each column or for each wanted value. So does the record that is written of a key, where its types
  and the length of its header are numbers of 64 bits.

Not proven yet, so partial, and a `#[total]` caller cannot call them: the loose `==` of `Value`, and what `Debug` and
`Display` write. The `Default` of `NewDatabase` is total, but no contract says what it holds, and no law says that
`compare_damaged_record` and `compare_record` agree on a whole record. Tests alone hold these. No proof says that two
sets of pages are equal by `==` exactly where they have the same pages, nor that `specs/` says what the document of the
format or the functions of SQLite say, which a reader has to compare.

## Example

Reads the rows on a leaf of a table:

```rust
use rattlebell__sqlite_format::{
    encode_record, Cell, FormatError, NewCell, PageGeometry, PageHeader, PageNumber, PageRole, PageSize, RecordReader,
    SchemaFormat, TreeKind, ValueRef,
};

fn rowids(page: &[u8], number: PageNumber, geometry: &PageGeometry) -> Result<Vec<i64>, FormatError> {
    let header = PageHeader::parse(page, number, geometry)?;
    let mut rowids = Vec::new();
    for index in 0..header.cell_count {
        let offset = header.cell_offset(page, index)?;
        rowids.extend(Cell::parse(page, offset, header.kind(), geometry)?.rowid);
    }
    Ok(rowids)
}

let geometry = PageGeometry::new(PageSize::new(512).unwrap(), 0).unwrap();
let number = PageNumber::new(2).unwrap();

let row = encode_record(&[ValueRef::Integer(7), ValueRef::Text(b"seven")], SchemaFormat::NEWEST);
let NewCell::Whole(cell) = NewCell::row(42, &row, &geometry) else {
    panic!("the row needs an overflow chain");
};

let mut page = vec![0; 512];
let leaf = PageRole { tree: TreeKind::Table, right_child: None };
let empty = PageHeader::empty(leaf, number, &geometry);
let mut fields = *empty;
fields.content_start -= cell.len();
fields.cell_count = 1;
let header = empty.with_fields(fields).unwrap();
page[header.content_start..].copy_from_slice(&cell);
header.put_cell_offset(&mut page, 0, header.content_start);
header.write_to(&mut page);

assert_eq!(rowids(&page, number, &geometry), Ok(vec![42]));
assert_eq!(RecordReader::new(&row).next(), Some(Ok(ValueRef::Integer(7))));
```

## API

Places and numbers:

- `PageSize::new(bytes)`: a power of two from 512 to 65536. `PageNumber::new(number)`: `None` for 0;
  `PageNumber::FIRST` is page 1. `number_or_zero(page)` is the number the file holds for an `Option<PageNumber>`.
- `PageGeometry::new(page_size, reserved)`: what follows from the size of a page alone. `page_size`, `usable_size`,
  `reserved`, `local_payload(kind, payload_length)`, `overflow_capacity`, `overflow_page_count(kind, payload_length)`,
  `lock_byte_page`, `offset_of(page)`, and for a database with auto-vacuum `map_page_for(page)`, the page of the pointer
  map with the entry of a page, and `is_map_page(page)`.
- `TreeKind`: `Table` or `Index`, what a tree holds.
- `PageKind`: `TableInterior`, `TableLeaf`, `IndexInterior`, `IndexLeaf`, with `from_flags`, `flags`, `is_leaf`, and
  `tree`, the `TreeKind` of its tree.
- `PageSet`: a set of page numbers, small also for a few pages of a large file. `new`, `insert`, `contains`, `len`.
- `Varint { value, length }`: `read(bytes)`, `length_of(value)`, and `append(value, bytes)`. None is longer than
  `Varint::MAX_LENGTH`. `get_u16`, `get_u32`, `put_u16`, and `put_u32` are the big-endian numbers of the format.
- `LOCK_BYTES_OFFSET`, `DATABASE_HEADER_LENGTH`, and `PAGE_NUMBER_LENGTH`, the 4 bytes of a page number in the file.

The database header:

- `DatabaseHeader`: `new(&NewDatabase)`, `parse(page)`, `write_to(page)`, `write_versions_to(page)`, which writes the
  two versions alone, `names_wal_mode()`, whether they say that the database uses a write-ahead log,
  `stated_page_count()`, which is `None` where the size of the file counts instead, and `record_commit(page_count)`.
- `NewDatabase { geometry, encoding, auto_vacuum }`, `TextEncoding`, whose `number()` is the one in a header, and
  `AutoVacuum`. The `Default` of `NewDatabase` is what SQLite starts with: pages of 4096 bytes with none reserved, UTF-8,
  and no auto-vacuum.
- `SchemaFormat`: `new(number)`, `UNSET`, which the header of a new database has, and `NEWEST`, which the first table
  gives it.
- `FormatVersion`: `RollbackJournal` or `WriteAheadLog`, what a program has to know to read the file. `WriteVersion`,
  what it has to know to write it: `Known(FormatVersion)`, or `Unknown(LaterVersion)` from a later SQLite.
  `WriteVersion::from_number(number)` makes either, and nothing else makes a `LaterVersion`, whose `get()` is its
  number.
- `HeaderFields { tree: TreeFields, caller: CallerFields }`: the fields above the pager, those the trees write and those
  their caller writes, with `auto_vacuum()`. The `encoding` of the latter is `None` while that is open, up to the first
  table: `DatabaseHeader::new` leaves it so, and the file holds a 0.

Records and their order:

- `Value<Bytes = Vec<u8>>`: `Null`, `Integer(i64)`, `Real(f64)`, `Text(Bytes)`, `Blob(Bytes)`; a text is the raw bytes
  in the encoding of the database, which may be damaged. `ValueRef<'a>` is `Value<&'a [u8]>`. `ValueRef::to_value()`
  copies the bytes, `Value::as_value_ref()` lends them, and `Value::nan_as_null()` makes a NaN NULL, as a record and a
  comparison take it. `Value::from` takes each integer that an `i64` always holds, so none of `u64` and `usize`, a
  `bool` as 1 or 0, an `f64`, a `&str` or `String` as a text in UTF-8, a `&[u8]` or `Vec<u8>` as a blob, and an `Option`
  of any of these with `None` as NULL. `into_encoding(encoding)` brings a text of UTF-8 into the encoding of a database
  as `from_utf8` does, `into_utf8(encoding)` one of a database into UTF-8 as `to_utf8` does, and both leave any other
  value as it is. `byte_count()` is the length of a text or a blob, and 0 for any other value.
- `encode_record(values, schema_format) -> Vec<u8>`: the record as SQLite writes it. The integers 0 and 1 take no
  content from schema format 4 on, and a NaN is written as NULL.
- `RecordReader::new(record)`: an iterator of `Result<ValueRef<'_>, RecordError>` that reads each value when it is asked
  for and ends after its first error.
- `read_damaged_value(record, column) -> Option<ValueRef<'_>>`: one value of a record that can be damaged, such as a
  sample in `sqlite_stat4`, where the reserved types 10 and 11 are NULL, as in SQLite. It is `None` where the record
  ends or a fault stands before the end of the value.
- `RecordLayout::new(start, record_length)`: an iterator of `Result<ValuePlace, RecordError>` over the header alone,
  which is all that `start` has to hold. A `ValuePlace` has the `serial_type`, the `offset`, and the `length` of a
  value, and `read(content)` gives the value from those bytes. `RecordLayout::header_length(start, record_length)` says
  from the first nine bytes how long the header is. The layout judges a damaged record as SQLite does where it reads a
  column: the reserved types 10 and 11 are NULL, a header that states a length of 0 has no values, and one that holds
  no type is `RecordError::HeaderLength`.
- `rowid_of_entry(entry) -> Result<i64, RecordError>`: the rowid at the end of the record of an index entry, also where
  too much stands before it.
- `KeyOrder::new(columns: Vec<KeyColumn>, encoding)`: the order of the keys of an index. `KeyColumn` is a `collation`
  and a `direction`, `SortDirection::Ascending` or `Descending`.
  - `compare_record(record, probe) -> Result<Ordering, RecordError>`: how a record orders against a `KeyProbe`, over the
    key columns alone. It allocates only to convert UTF-16.
  - `compare_damaged_record(record, values) -> Ordering`: how a record that can be damaged orders against the first
    values of a key. Each fault counts for what SQLite makes of it, and what it cannot tell is `Equal`, as is a record
    that has all the values. For a record of a tree use `compare_record`, which tells the fault.
  - `column_count()`: how many values a record needs, so that it compares with every probe.
  - `columns()`: the columns of the key, the first one first.
- `KeyProbe<'a> { values, on_prefix }`: the values to search for, and how a record that has all of them orders against
  them: `Less` finds the end of such records, `Greater` their start, and `Equal` any of them.
- `Collation`: `Binary`, `NoCase`, `RTrim`, and `Custom(Arc<CollatingFunction>)`. `Binary` compares the bytes in the
  encoding of the database, the others the text as UTF-8. `Collation::compare_values(left, right, encoding)` orders two
  values as a key column does: NULL before numbers, then texts by the collation, then blobs, with a NaN as NULL.
- `CollatingFunction`: a collation of the caller, `dyn Fn(&[u8], &[u8]) -> Ordering + Send + Sync`, which says how the
  first text orders against the second.

Texts, which may be damaged, so that no function refuses one:

- `to_utf8(text, encoding) -> Cow<[u8]>`: a text of the database in UTF-8, as SQLite converts it. One of UTF-8 stays as
  it is. Of UTF-16 a last odd byte is dropped, any surrogate takes the unit behind it for its other half, and one at the
  end is written in three bytes.
- `from_utf8(utf8: Cow<[u8]>, encoding) -> Vec<u8>`: a text of UTF-8 in the encoding of a database. In UTF-8 it stays as
  it is, and in UTF-16 each character is what `read_character` gives, of a code past the last character the low bits.
  `encoded_length(utf8, encoding)` tells beforehand how many bytes that takes.
- `read_character(utf8)`: the first character and the number of its bytes, `None` for an empty text. A lead byte takes
  every byte of a tail behind it, and a byte of a tail alone is a character. A lead byte alone is U+FFFD, and so is
  ASCII or a surrogate in several bytes. `characters(utf8)` is the iterator `Characters` over each, with its bytes.
- `decode_character(utf8)`: the same of at most 4 bytes, and what they say also where `read_character` gives U+FFFD.
- `append_character(code, utf8)`: writes a character in UTF-8, also a surrogate.
- `is_tail_byte(byte)`: whether a byte goes on with a character. `tail_length(utf8)` counts those at the start, and
  `count_tail_bytes(utf8)` all of them, which is how many more bytes than characters a whole text has.
- `first_characters_and_tails(content, count)`: the first characters, where every byte of a tail belongs to what stands
  before it, also at the start.
- `split_at_character(text, count: u64) -> (&[u8], &[u8])`: the first characters and what stands behind them, as `substr`
  cuts a text, and `count_characters(text)` is how many `length` counts. Of a damaged text that can be another number
  than of `characters`, since a byte of a tail that no lead byte stands before takes every such byte behind it. To these
  two and to `first_characters_and_tails` a NUL is a character like any other, while SQLite ends the text there, so cut
  a text by `until_nul` first for the answer of SQLite.
- `until_nul(text)`: the text up to its first NUL, where a C string ends.
- `is_space(byte)`: whether a byte is white space to SQLite, with the vertical tab. `without_leading_spaces(text)` is the
  text behind it.
- `without_start(text, start) -> Option<&[u8]>`: what stands behind the start of a text, whatever the case of A to Z.
  `begins_with(text, start)` is whether it has that start.
- `leading_integer(text) -> Option<i32>`: the number that a text begins with, to the base 10 or, behind `0x`, to the
  base 16, and `None` without one or where 32 bits do not hold it. SQLite reads the values of a PRAGMA so.
- `is_name_byte(byte)`: whether a name without quotes can hold a byte.
- `unquote(text) -> Option<(Vec<u8>, usize)>`: what the quotes at the start of a text hold, and how many bytes they take
  with it. `is_quote(byte)` tells the four that can open, `closing_quote(quote)` is the one that closes what such a one
  opens, and one that nothing closes holds the rest. `in_quotes(text, quote)` puts a text between two of them, from
  which `unquote` takes it out again.

Pages:

- `PageRole`, `PageHeader`, `Cell`, and `CellPayload` name other pages by a `PageNumber`, and a 0 in the file where a
  page has to be is an `Err`. `parse_unlinked` of `PageHeader` and of `Cell` reads the same with each number as it
  stands in the file, a `PageHeader<u32>` or a `Cell<u32>`, and takes a 0 too, for a check that goes on behind it.
- `PageRole { tree: TreeKind, right_child }`: what a page holds, with the page an interior one names beside its cells. A
  page without a right child is a leaf. `kind()` is its `PageKind`.
- `PageHeader`: the header of a page of a tree. `parse(page, number, geometry)`, `empty(role, number, geometry)`, and
  `write_to(page)`. It lends its `PageHeaderFields`: `role`, `first_free_block`, `cell_count`, `content_start`, and
  `fragmented_bytes`. To change them, copy them with `*header`, change the copy, and give it to `with_fields(fields)`,
  which is an `Err` for what the page has no room for. `PageHeaderFields::empty(role, geometry)` are those of a page
  without cells. `kind()` answers from the role.
  - `pointers_start()` and `pointers_end()`: where the cell pointers lie. `cell_offset(page, index)` and
    `put_cell_offset(page, index, offset)` read and write one, and `cell_offsets()` is the range one may have.
  - `free_blocks(page)`: the iterator `FreeBlocks` over each `FreeBlock { offset, size }` in ascending order, up to the
    first damaged one, which is an `Err`. `FreeBlock::write_to(page, next)` writes one.
- `Cell { left_child, rowid, payload, length }`: `parse(page, offset, kind, geometry)` reads a cell in the image of its
  page or, with an offset of 0, one that stands alone. Only an interior page has a `left_child`, only a table a `rowid`,
  and every page but an interior one of a table a `payload`; a part the kind lacks is `None`.
  `Cell::put_left_child(page, offset, left_child)` changes the page below a cell.
- `CellPayload { length, local_start, local_length, first_overflow }`: `local_range()` is the part in the cell, and
  `put_first_overflow(page, first_overflow)` changes the first page of the overflow chain.
- `NewCell`: a new cell from `row(rowid, payload, geometry)` or `key(left_child, payload, geometry)`. It is `Whole` with
  its bytes, or `Spilling(SpillingCell)`: `spilled()` is the part for the overflow chain, and
  `into_bytes(first_overflow)` gives the cell once the chain has a first page. `NewCell::divider(left_child, rowid)`
  gives the bytes of a cell of an interior page of a table. `NewCell::key_with_child(cell, left_child, geometry)` and
  `NewCell::key_without_child(cell, geometry)` turn the cell of an index leaf into one of an interior page and back.
- `CELL_POINTER_LENGTH`, 2, and `MIN_BLOCK_LENGTH`, 4, the fewest bytes a cell or a free block takes.
- `OverflowPage { next, content }`: `parse(page, geometry)`, `write_to(page)`, and `put_next(page, next)`, which leaves
  the content.
- `FreelistTrunk { next, leaf_count }`: `parse(page, geometry)`, `write_to(page)`, `leaf(page, index)`,
  `add_leaf(page, leaf, geometry)`, which is `false` where the trunk is full, and `take_leaf(page, index)`.
  `capacity(geometry)` is the most leaves a reader takes, `fill_limit(geometry)` the number a writer stops at.
- `PointerMapEntry`: `Root`, `FreePage`, `FirstOverflow { cell_page }`, `LaterOverflow { previous }`, or
  `TreePage { parent }`. `read(map_page, page, geometry)` gives the entry of a page, and
  `write_to(map_page, page, geometry)` writes it. `kind_number()` and `parent()` are the two numbers the file holds.

Errors: `FormatError` for a page or a header, `RecordError` for a record, both with `Display`.

The types have the lawful `Eq`, `Ord`, and `Hash`, but for these: `Value` and `ValueRef` hold an `f64`, so they have the
loose `PartialEq` alone, and `KeyProbe`, which borrows them, has no comparison. `Collation` may hold a function of the
caller, so it, `KeyColumn`, and `KeyOrder` have none. The iterators `RecordReader`, `RecordLayout`, `FreeBlocks`, and
`Characters` have none either.

## Assumptions and limits

- What a function reads is checked, and what lies behind it is not: `PageHeader::parse` leaves the cell pointers and the
  free blocks to `cell_offset` and `free_blocks`, and a reader of records ends before the faults it never reached.
  Whether pages belong together is for the layer that follows their links.
- `CellPayload::length` is what the cell states, up to 2^64 - 1, compared with nothing: do not allocate by it.
- A write panics on a page image that is too short, as an index does, and on an offset or a count that no page has. It
  never depends on bytes of a file.
- A few faults that SQLite reads past are an `Err` here, since SQLite never writes them: cell content that begins inside
  the cell pointers, a fault in a value whose storage class alone would decide a comparison, a record whose header
  states a length of 0 for all but `RecordLayout`, an entry of the pointer map that names a parent for a root or a free
  page, and a text encoding above 3, of which SQLite takes the lowest two bits.
- A varint longer than it has to be is read, as SQLite reads it. `Varint::length` is the length it took. Where SQLite
  compares a record with a number or NULL, it takes the first byte of a type for the whole one, which
  `compare_damaged_record` follows and `compare_record` does not.
- A text of a damaged UTF-16 database converts as SQLite converts it, so `NOCASE` and `RTRIM` keep its order.
- The write-ahead log is not here; `DatabaseHeader::names_wal_mode` says whether a database uses one.

## License

Apache License 2.0, see [LICENSE](LICENSE).
