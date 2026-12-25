# @rattlebell/sqlite_btree

The trees of [SQLite 3](https://sqlite.org/fileformat2.html#b_tree_pages) for Rattle: the tables and indexes of a
database file with cursors, insert, delete, and balancing, the freelist, and auto-vacuum with its pointer map. A table
maps rowids to payloads, an index is a set of records in the order of its keys, and each is named by its root page. The
trees know no schema and no SQL. A damaged file is an `Err`, never a panic, and no error holds content of a database.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_btree::{Btree, BtreeError, SeekPosition, TreeKind};
use rattlebell__sqlite_format::{AutoVacuum, NewDatabase, PageGeometry, PageSize, TextEncoding};
use rattlebell__sqlite_pager::{Pager, PagerOptions, PagerSettings, WriteIntent};
use rattlebell__sqlite_vfs::{MemoryVfs, OpenMode};

fn store(btree: &mut Btree) -> Result<Vec<i64>, BtreeError> {
    btree.begin_write(WriteIntent::Reserved)?;
    let root = btree.create_tree(TreeKind::Table)?;
    let cursor = btree.open_row_cursor(root);
    for rowid in [3, 1, 2] {
        btree.insert_row(cursor, rowid, b"a record")?;
    }
    assert_eq!(btree.seek_rowid(cursor, 2)?, SeekPosition::Found);
    btree.delete(cursor)?;
    btree.commit()?;

    let mut rowids = Vec::new();
    let mut is_on_row = btree.first(cursor)?;
    while is_on_row {
        rowids.push(btree.rowid(cursor)?);
        is_on_row = btree.next(cursor)?;
    }
    btree.end_read()?;
    Ok(rowids)
}

let options = PagerOptions { access: OpenMode::ReadWriteCreate, settings: PagerSettings::default() };
let pager = Pager::open(Arc::new(MemoryVfs::new(1, 0)), "/notes", options).unwrap();
let new_database = NewDatabase {
    geometry: PageGeometry::new(PageSize::new(4096).unwrap(), 0).unwrap(),
    encoding: TextEncoding::Utf8,
    auto_vacuum: AutoVacuum::Off,
};
let mut btree = Btree::open(pager, new_database);
assert_eq!(store(&mut btree), Ok(vec![1, 3]));
```

## API

`Btree::open(pager, new_database)`: the trees of the database a `Pager` holds. An empty database becomes as
`new_database` says with its first write.

Transactions:

- `begin_read`, `begin_write(intent)`, `commit`, `rollback`, `end_read`, and `change_settings(change)` are those of the
  pager. `begin_write` also makes the first page of an empty database, the root of an empty table, and `commit` first
  gives back every free page where auto-vacuum is `Full`.
- `open_savepoint() -> usize`, `release_savepoint(index)`, `rollback_to_savepoint(index)`.
- `pager() -> &Pager` answers what the pager knows, such as its `transaction()`, `page_count()`, `savepoint_count()`,
  and `settings()`. A shared reference changes nothing past the trees.
- `geometry() -> PageGeometry`: the size of the pages, while the database is empty the one of `new_database`.
- `header()`, and `update_caller_fields(change)`, which writes the fields of the header the trees do not use, such as
  the schema cookie, and the schema format, which a new database leaves at 0 until its first table is made.

Trees:

- `create_tree(kind: TreeKind) -> PageNumber`: an empty `Table` or `Index`.
- `clear_tree(root) -> u64` takes every entry out and answers how many there were; `count_entries(root)` reads the
  whole tree to count them.
- `drop_tree(root) -> Option<PageMove>`: with auto-vacuum the root of another tree may move into the gap, from
  `PageMove::from` to `PageMove::to`, and the caller has to rename it in its schema.
- `incremental_vacuum(pages) -> u32`: gives back up to `pages` free pages and answers how many, 0 without auto-vacuum.
- `check_integrity(roots, limit) -> Vec<IntegrityFault>` reads the whole database and answers what is wrong with it, at
  most `limit` faults, none for a sound one. `roots` names every tree, the first page among them, in the order to check
  them in. `IntegrityFault { place: FaultPlace, kind: FaultKind }` says where and what, and its `Display` is the line
  `PRAGMA integrity_check` of SQLite 3.55.0 prints for it. Damage is no `Err`, except where the header of the file is no
  longer one.

Cursors:

- `open_row_cursor(root) -> RowCursorId` for a table and `open_key_cursor(root, order: KeyOrder) -> KeyCursorId` for an
  index. The calls for both take either as `impl Into<CursorId>`. `close_cursor(cursor)` closes one. The id of a closed
  cursor, or one of another `Btree` that names a cursor of the other kind here, is `BtreeError::NoCursor`.
- `first`, `last`, `next`, and `previous` go to an entry and answer whether there is one. A cursor that went past an end
  has no position, and a step from there is `BtreeError::NoEntry`.
- `seek_rowid(cursor, rowid)` and `seek_key(cursor, probe: &KeyProbe) -> SeekPosition`: `Found`, else `AtSmaller` or
  `AtLarger` on an entry beside the place, or `EmptyTree`.
- `rowid(cursor)`, `payload_length(cursor)`, `payload(cursor)`, and `read_payload(cursor, offset, buffer)` read the
  entry.
- `insert_row(cursor, rowid, payload)` and `insert_key(cursor, record)` replace the entry with the same key and leave
  the cursor on the new one. `delete(cursor)` leaves it in the gap, from where `next` and `previous` go to the entries
  beside it.
- A key is written over one of its length, and a row over one of its length that the cursor has read where it stands.
  Every other entry takes its overflow pages before those of the old one become free, as in SQLite.
- `expect_ascending_keys(cursor)` says that the keys a `KeyCursorId` puts in come in the order of the index, as where
  `CREATE INDEX` fills it. Then the pages are left full. In any other order the index is sound all the same.

A change never invalidates a cursor. The others of the tree keep their entry, or stand in its gap once it is gone, also
after a vacuum or a rollback to a savepoint. A `rollback` takes the position of every cursor, `end_read` closes them,
and `drop_tree` is `BtreeError::CursorsOpen` while any cursor is open.

Errors: `BtreeError`, with `Display`. `Corrupt { page, fault: TreeFault }` names the page that shows the damage. After a
change that failed halfway each further change, a savepoint, and a commit are `RollbackDue`, until a `rollback` or a
`rollback_to_savepoint` to one opened before the failure.

`BtreeError`, `TreeFault`, `IntegrityFault`, `FaultPlace`, `FaultKind`, `PageMove`, `SeekPosition`, and the ids of
cursors have the lawful `Eq`, `Ord`, and `Hash`. `Btree` holds an open file, so it has no comparison. `TreeKind` is that
of `sqlite_format`.

## Assumptions and limits

- Nothing checks that an index stands in the order its cursor names. With another order a seek misses entries, and an
  insert puts its key in the wrong place.
- The trees do not relate a table to its indexes: the caller changes both.
- `payload_length` is what the entry states. `payload` compares it with the size of the database before it allocates.
- A payload has at most 2147483647 bytes, as a value of SQLite.
- The files are not equal byte for byte to those of SQLite: a vacuum moves pages to other places. The same changes in
  the same order leave as many pages, as many free ones, and the same roots, also with auto-vacuum.
- A read of a damaged database can give entries that are wrong but well formed, also twice. A walk ends all the same: no
  tree is read deeper than 20 pages, a chain at most as long as the database, and a cursor that enters more pages in one
  direction than the database has answers an error.
- The page and the pointer map of a free page are checked before it is used, where there is a map. Without one, a
  change refuses a page it uses itself only where it would take that page as free or write the freelist into it. Every
  other page in use that a freelist names goes unnoticed, as in SQLite.
- An overflow chain that comes back to itself, or names a page on the way from the root to its cell, is an error before
  a page of it becomes free. One that names a page of another entry or tree goes unnoticed, as in SQLite.
- `check_integrity` finds what SQLite finds in the pages, and no more: not the order of the keys of an index, not a page
  of an index below a table or the reverse, and not whether an index has an entry for each row. The rest of
  `PRAGMA integrity_check` needs the schema.
- A payload that is not empty and begins with 0 or 1 is no record, which `check_integrity` reports although
  `insert_row` takes it.
- The line for a rowid out of order names that rowid, as in SQLite, so `FaultKind::RowidOrder` holds one.
- The faults differ from those of SQLite in two kinds of damage. Of a payload length above 32 bits SQLite reads the low
  32 bits alone. Where the content of the cells begins inside the list of their offsets, `check_integrity` says "free
  space corruption", while SQLite may go on and name what it meets there.

## License

Apache License 2.0, see [LICENSE](LICENSE).
