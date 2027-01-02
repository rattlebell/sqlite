# @rattlebell/sqlite_btree

The trees of [SQLite 3](https://sqlite.org/fileformat2.html#b_tree_pages) for Rattle: the tables and indexes of a
database file with cursors, insert, delete, and balancing, the freelist, and auto-vacuum with its pointer map. A table
maps rowids to payloads, an index is a set of records in the order of its keys, and each is named by its root page. The
trees know no schema and no SQL. A damaged file is an `Err`, never a panic, and no error holds content of a database.

The functions of its API are partial so far, so a `#[total]` caller cannot call them yet.

## What is proven

`bell check` proves these claims in the words of `specs/`. The contracts in `src/` state those on one function, and
`lemmas/Laws.antt` lists the others. Most are of what `src/core/` decides: about the cells of one page, about
neighbouring pages below one parent, whose cells are spread over new pages after a change, about which page something
may use, and about a payload that is cut over the pages of a chain. The last ones are of the functions that read and
write the file by these decisions.

Of the edits of a page (`page_edit.rt`, over the free bytes that `free_space.rt` keeps). A page is sound where its
cells, its free blocks, and its fragments make up its whole cell content, and no byte belongs to two of them:

- The cells of a sound page are a list. An insert puts the new cell between the others, a removal takes one out, and the
  page is sound again, with the same right child.
- At an index up to the number of its cells, a sound page refuses a cell of its kind only where the cell takes more with
  its pointer than the others leave free, however scattered the free bytes are. It refuses a removal only where it has
  no such cell.
- A page that is written anew holds the cells it is given, with zeros between its pointers and them.
- Of a removed cell nothing is left but the head of a free block, 4 bytes, where `SecureDelete` is `On` or `Fast`.
- Whatever bytes a page holds, an edit changes none in front of its header and none that the database does not use. An
  edit that fails changes no byte at all.

Of which cells go to which page (`distribution.rt`), for cells of any sizes:

- Each cell goes to one page or into the parent, and all stay in their order. Between two pages one cell goes up, and
  between the leaves of a table none does.
- The cells of each page fit on it with their pointers. Only a page that stands alone can be empty, where there are no
  cells.
- No other way to spread the cells needs fewer pages.
- With ascending inserts each page but the last has no room for the cell behind its own, or the page behind it holds one
  cell alone.
- `TreeFault::FreeBytes` comes back only where a cell is larger than the room of a page, or where there is no way to
  spread the cells.

Of the cells of a page in memory (`page_cells.rt`):

- A cell that is read has the bytes of the page that it states, and lies inside that page for any bytes. Else the answer
  is an error.
- A page that is read has the cells that its pointers lead to, in their order. Where a pointer leads to none, or the
  cells do not fit on a page together, the answer is an error.
- The cells fit on a page exactly where they take no more with their pointers than it has behind its header. What they
  leave is the count of its free bytes.
- Where new cells divide the pages below a parent, they stand in the place of the old ones, and the cell behind them, or
  the right child, names the last new page. Everything else in the parent stays as it was.

Of the pages that are spread anew (`sibling_cells.rt`):

- They stand beside at most two cells of the parent, or one with ascending inserts, and the child that changed is one of
  them.
- The new pages and the cells between them hold the entries that the old ones held, in the same order, and above the
  leaves with the same pages below them. Only the bytes that fill a key of an index up to 4 bytes can differ once it
  was in the parent.
- Above the leaves of a table the cell behind a page names that page with the rowid of its last row. Elsewhere it is the
  entry behind the page, and the page below that entry is the last one below the page.
- A page of another kind than its neighbours is `TreeFault::WrongKind`. A cell between two pages that is no cell of an
  interior page is `TreeFault::Format`, except between the leaves of a table, where nothing reads it.

Of the pages that a change stands on (`pages_in_use.rt`), and of the free page that it takes next (`page_choice.rt`):

- A page is claimed once until it is released, and a second claim is `TreeFault::UsedTwice`. The first page is in use
  from the beginning and stays so. A claim or a release changes nothing for any other page.
- Of a trunk of the freelist, `Any` takes the first leaf, `Near` the first of those nearest to its page, and `Exactly`
  only the leaf that is its page. A leaf that is no page number is an error exactly where the search comes to it.

Of a walk from page to page (`loop_guard.rt`):

- As long as no page changes, a walk that asks its guard before each page passes at most three times as many pages as
  the file has, whatever page each of them names next. The guard takes no memory for the pages behind the walk.

Of a search among the cells of one page (`walk.rt`):

- In whatever order the cells stand, it ends at one that is equal to what it looks for, or in a gap. The cell in front
  of the gap is less and the one behind it greater, where there is one, and the answer says on which side of the gap
  the cell stands that the search compared last. It ends where each comparison does, and fails only with an error that a
  comparison of one of these cells gave.

Of a walk over the entries of a tree (`walk.rt`), and of the path that leads it from the root down (`page_path.rt`):

- From a slot between two cells of a page, a walk goes to the cell beside it where that is an entry. A cell that only
  divides the rows of a table leads it down through the slot on its other side. A slot that it comes to leads down
  first, except on a leaf, and the end of the page leads up.
- Whatever pages a file names, a path has at most 20 of them and none twice, and the first page is only ever its root.
  A page that it refuses leaves it as it is: with 20 pages that is `TreeFault::TooDeep`, and else
  `TreeFault::UsedTwice`.
- From the root on in one direction, a path goes down to fewer pages than the database has, however often it goes up
  between them. The next one is `TreeFault::UsedTwice`.
- A change at the end of a path stands on each page of that path, from the root on, before it takes its first page.

Of a part of a payload that stands in a cell and the overflow pages of its chain (`payload_part.rt`):

- A walk over the pieces reads exactly the bytes of the part, without a gap and none twice, wherever the payload is cut.
  Read as one part, a payload that was cut over a cell and its pages comes back whole.
- A walk that writes changes the bytes of the part alone.
- Whole pages in front of the part can be passed over, and change nothing of this.
- A part that ends behind the payload has no place in it, which is known before any page is read.
- The overflow pages that a cell and a length ask for are the fewest that hold the payload. Where the database has fewer
  pages than these, or the memory no address for each byte, the answer is `TreeFault::PayloadLength`.

Of the free pages of a database with auto-vacuum (`free_pages.rt`, `content_pages.rt`), and of the plan that gives them
back (`vacuum_plan.rt`):

- A page joins the free ones once, and only where it is a page of the database that is not the first, and holds neither
  a part of the pointer map nor the lock bytes.
- The plan gives back as many free pages as are asked for, or all where these are fewer, and ends the database at a page
  that takes content.
- Each page in use behind the new end moves to a free page before it, and no page moves that stands before the new end.
  No two pages move to the same one, and all keep their order.
- The free pages that no page moved to stay free, and no other page is called free.

A damaged page makes none of these functions panic. What they read of it and cannot use is an `Err`. An edit that reads
nothing of the damage succeeds, and the page is as damaged as before. Only the arguments of a caller can make three of
the functions panic: `replace_dividers` where the parent does not have the cells it names, `FreeSpace::write_to` where
the page is too short, and `WalkDirection::slot_beside` where no number follows the index.

All of these functions but `FreeSpace::write_to` and the edits of a page are also proven to end. Of those it is not
stated, because they rest on functions of `sqlite_format` that state when they panic, but not that they end.

Of the functions that read and write the file (`allocation.rt`, `overflow.rt`, `links.rt`, `long_walk.rt`,
`pointer_map.rt`, `tree_page.rt`, `trees.rt`), whatever bytes the file holds:

- A page that is allocated is none of those that the change stands on, and joins them. `Exactly` gives no other page
  than its own. A page that is freed is not the first one, and leaves them. Where either fails, they are the same as
  before.
- The pages of a new overflow chain differ from each other, none of them was one that the change stands on, and fewer
  would not hold the payload.
- The pages of a chain that a change gets to write or to free differ from each other. Those that it did not get before
  are none that it stands on.
- `Btree::extend_payload` leaves the bytes that were known and reaches the end it was asked for. Where it fails, the
  start is the same as before. That it does not pass the end of the payload is proven of `extend_start`, which it calls.
- `read_whole`, whose bytes `Btree::payload` answers, gives as many as the entry states. Of `Btree::payload` itself
  nothing is stated.
- A read of a part that ends behind the payload is `BtreeError::PastPayload`, before a page is read or a byte of the
  buffer is written.
- A walk along an overflow chain or the trunk list of the freelist goes from each page to the one that it names, and
  asks its guard at each. So as long as no page changes, it passes at most three times as many pages as the file has.
- Each page that a walk over a whole tree reads is none that it read before, stands at most 19 pages below the root, and
  is of one kind with the root. The first page is only ever the root. Only with each hundredth page can the caller end
  the walk.
- A page of a tree has the header that its bytes state. The entry of a page in the pointer map stands on the map page
  that the format has for it. A file that names the first page or a map page where an entry has to be is damaged there.
- A cell of such a page is the one that its pointer leads to. A search for a row compares the rowids that the cells of a
  page state, and ends on that page as `walk.rt` says. It fails only where it comes to a cell that states no rowid.
- `create_tree` never answers the first page, and `drop_tree` never drops it. Where another root moves for that, it
  moves to the page of the dropped one.
- A fault in the bytes of a page is `BtreeError::Corrupt` and names that page.

Of the search and the walk in a tree (`seek.rt`), where they answer `Ok`, the source of the pages says which database it
reads (`page_source.rt`), and the tree can be read whole, with at most 20 pages from the root to a leaf:

- A walk from one end of a tree to the other gives each entry once, forwards in the order of the tree and backwards in
  the reverse. Each step goes to the entry beside the last one. Where there is none the path stays, as after an error.
- In a table whose rowids ascend, a search for a row ends at the row exactly where the table has it. Else it ends in the
  gap between the largest smaller rowid and the smallest larger one, and a step from there leads to either.
- In an index whose keys ascend in the order of the search, a search for a key ends at one that orders as the values it
  is given, and only where there is none in the gap where it would stand. Several keys can begin with the values of the
  first columns alone, and then nothing says at which of these it ends. It compares all bytes of a key, also those in
  overflow pages. Nothing is claimed for a column whose collation is a function of the caller.
- A search for a key that begins with an entry on the last page of the index ends where one from the root does, or gives
  up before it.
- `read_whole` gives the bytes that the cell of an entry holds and then those of the pages that its chain names.

Of a cursor whose tree may change (`cursor.rt`), where its calls answer `Ok` and the source says which database it reads:

- Before a change a cursor on an entry is saved: it keeps the key of that entry in place of the path, in a table the
  rowid and in an index the whole record.
- Used after the change, it is where a search for that key ends, whatever the change did to the tree. So in a table whose
  rowids ascend it stands on its row exactly where the table still has that, else in the gap that the row left. In an
  index it stands on an entry that orders as all the values of its key. That can be a longer key which begins with them.
- From an entry and from a gap alike, a step goes to the next entry in its direction, and it answers whether there is
  one.
- The rowid, the payload, and the cell that it reads are those of the entry where it is. A cursor on an entry stays
  there while nothing changes, also where a read fails.

The pager states no contract on what it reads, so it does not say which database that is. For a file these claims hold
as far as the pager gives the pages of that file. `PageList`, the pages of a database in memory, says it, so a source
can do what they ask.

Not proven, only tested: that the pages are as evenly full as in SQLite, that a page which these edits alone filled has
at most 60 fragmented bytes, which cells an edit leaves on a page that is not sound, that the functions on a file never
panic, and everything else about them, as about where a seek leaves a cursor, the vacuum, and the integrity check. The
pager states no contract on what it reads and writes, so these claims about a file have no proof:

- that the set of free pages loses exactly the page that an allocation takes, gains exactly the one that is freed, and
  is as long as the header says,
- that a page which is allocated is in no use that the change knows nothing of, such as in another tree, which only
  holds as far as the file is sound,
- that a page which was written to a file is read from it, and so a payload from the pages of its chain, and that a
  search finds in a file what was put into its tree,
- that a change saves each cursor on its tree before it writes the first page,
- that a vacuum carries the content of each page to where its plan says, and mends what names the page,
- that a walk over a tree comes to each of its pages, that a tree is empty once it is cleared, and that exactly its
  pages are free then.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_btree::{Btree, BtreeError, SeekPosition, TreeKind};
use rattlebell__sqlite_format::NewDatabase;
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
let mut btree = Btree::open(pager, NewDatabase::default());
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
- `auto_vacuum() -> AutoVacuum`: when it gives free pages back, while the database is empty as `new_database` says.
- `header()`, and `update_caller_fields(change)`, which writes the fields of the header the trees do not use, such as
  the schema cookie, and the schema format and the encoding, which a new database leaves open until whoever makes its
  first table settles both.
- `encoding() -> TextEncoding`: that of the texts, while the header names none the one of `new_database`.

The whole database, past its trees. `FormatVersion` comes from `sqlite_format`, and `CheckpointMode`, `Waiting`,
`PageCopy`, and `CopyProgress` from `sqlite_pager`:

- `convert_to(version: FormatVersion)` puts the database into WAL mode or back to the rollback journal, and
  `checkpoint(mode: CheckpointMode) -> Option<CheckpointOutcome>` copies the log into it. Both need that no transaction
  is open. WAL mode gives an empty database its first page, which has to hold the mode; the rollback journal is the mode
  of an empty one, so that stays as it is.
- `set_waiting(waiting: Waiting)` says how long each later call tries for a lock of another program.
- `release_cache()` gives the memory of every page back that the file has as it is.
- `release_lock()` gives up, outside of a transaction, every lock that the settings of the pager do not keep.
- `copy_pages(copy: &mut PageCopy, source: &mut Btree, pages) -> CopyProgress` puts the next `pages` pages of `source`
  in place of those of this database, in a write transaction that the first call begins and the caller commits. Between
  two calls the database holds a part of either. So until the copy `is_done` every change, a savepoint, a commit, and
  the use as a source are `BtreeError::RollbackDue`, while a read is not refused and sees a part of either database. The
  copy of an empty source has no schema, and gives an empty database its first page in the form of `new_database`.
- `new_database()` and `change_new_database(change)` read and change what an empty database becomes. One with pages
  keeps its form, but for an encoding that is open: there the value is only a note for a caller that builds the database
  anew, such as a `VACUUM`.
- `read_page(page) -> Vec<u8>`: the bytes of a page as the transaction sees them, zeros for the page of the lock bytes.
  All of them make an image of the database, before a commit too: the header there states how many pages there are.
- `secure_delete()` and `set_secure_delete(setting: SecureDelete)`: whether zeros take the place of what is deleted from
  then on. `Off` leaves the bytes in the file, `On` wipes them on every page, and `Fast` only on those that are written
  anyway, so a page that becomes free keeps them.

Trees:

- `create_tree(kind: TreeKind) -> PageNumber`: an empty `Table` or `Index`.
- `clear_tree(root, goes_on) -> u64` takes every entry out and answers how many there were.
  `count_entries(root, goes_on) -> u64` reads the whole tree to count them, and `has_entries(root) -> bool` the page of
  its root alone.
- `drop_tree(root, goes_on) -> Option<PageMove>`: with auto-vacuum the root of another tree may move into the gap, from
  `PageMove::from` to `PageMove::to`, and the caller has to rename it in its schema.
- `incremental_vacuum(pages) -> u32`: gives back up to `pages` free pages and answers how many, 0 without auto-vacuum.
  `can_vacuum() -> bool` says whether there is one to give back.
- `check_integrity(roots, scope: IntegrityScope, limit, goes_on) -> IntegrityReport` reads the trees at `roots`, in that
  order, and answers in `faults` what is wrong with them, at most `limit` faults, none for sound ones, and in
  `entry_counts` how many entries each has. With `IntegrityScope::Database` it checks the whole database, and `roots`
  names every tree, the first page among them; with `TreesAndFreelist` it adds the freelist alone, and with `Trees`
  nothing. `IntegrityFault { place: FaultPlace, kind: FaultKind }` says where and what, and its `Display` is the line
  `PRAGMA integrity_check` of SQLite 3.55.0 prints for it. Damage is no `Err`, except where the header of the file is no
  longer one.

The four calls with `goes_on: &mut dyn FnMut() -> bool` can take as long as the database is large, so they ask it with
every hundredth page, by the constant `PAGES_PER_QUESTION`. Where it answers `false` they end with
`BtreeError::Interrupted`. `clear_tree` and `drop_tree` have freed a part of the tree by then, so they leave a rollback
due. `PagerError::Interrupted` is another matter, a wait for a lock that ended, after which the call can be tried again.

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
- `payload_start(cursor) -> PayloadStart` gives the first bytes of the payload, as many as stand beside the entry, and
  the length of the whole. `extend_payload(cursor, start: &mut PayloadStart, end)` reads on until there are `end` of
  them, always to the end of an overflow page. So a caller that finds in the first bytes how far it has to read, such as
  one that wants a column of a record, reads none of the pages behind that.
- `insert_row(cursor, rowid, payload)` and `insert_key(cursor, record)` replace the entry with the same key and leave
  the cursor on the new one. `delete(cursor)` leaves it in the gap, from where `next` and `previous` go to the entries
  beside it.
- A key is written over one of its length, and a row over one of its length that the cursor has read where it stands.
  Every other entry takes its overflow pages before those of the old one become free, as in SQLite.
- `overwrite_payload(cursor: RowCursorId, offset, bytes)` writes over a part of a row where it stands. The row keeps its
  length, so bytes past its end are `BtreeError::PastPayload`, and a page that holds them already is not written.
- Each call for a part reads the overflow pages that hold it, and before them those that the cursor did not come by yet,
  since each names the next. It knows them until it goes to another entry or its tree changes otherwise.
- `expect_ascending_keys(cursor)` says that the keys a `KeyCursorId` puts in come in the order of the index, as where
  `CREATE INDEX` fills it. Then the pages are left full. In any other order the index is sound all the same.

A change never invalidates a cursor. The others of the tree keep their entry, or stand in its gap once it is gone, also
after a vacuum or a rollback to a savepoint. A `rollback` takes the position of every cursor, `end_read` closes them,
and `drop_tree` and `copy_pages` are `BtreeError::CursorsOpen` while any cursor is open.

Errors: `BtreeError`, with `Display`. `Corrupt { page, fault: TreeFault }` names the page that shows the damage. After a
change that failed halfway each further change, a savepoint, and a commit are `RollbackDue`, until a `rollback` or a
`rollback_to_savepoint` to one opened before the failure.

`BtreeError`, `TreeFault`, `IntegrityFault`, `FaultPlace`, `FaultKind`, `PageMove`, `PayloadStart`, `SecureDelete`,
`SeekPosition`, and the ids of cursors have the lawful `Eq`, `Ord`, and `Hash`. `Btree` holds an open file, so it has no
comparison. `TreeKind` is that of `sqlite_format`.

## Assumptions and limits

- Nothing checks that an index stands in the order its cursor names. With another order a seek misses entries, and an
  insert puts its key in the wrong place.
- The trees do not relate a table to its indexes: the caller changes both.
- `payload_length` and `PayloadStart::length` are what the entry states. `payload`, `read_payload`, and `extend_payload`
  compare that with the size of the database, before they allocate where they do.
- A payload has at most 2147483647 bytes, as a value of SQLite.
- The files are not equal byte for byte to those of SQLite: a vacuum moves pages to other places, and a page that is
  written anew has zeros between its cells, where SQLite can leave old bytes with `secure_delete` off. The same changes
  in the same order leave as many pages, as many free ones, and the same roots, also with auto-vacuum.
- `SecureDelete::On` wipes the database file. The rollback journal and the write-ahead log hold what a page was before
  until they are cut or written over, as in SQLite.
- A read of a damaged database can give entries that are wrong but well formed, also twice. A walk ends all the same: no
  tree is read deeper than 20 pages, a chain at most as long as the database, and a cursor that enters more pages in one
  direction than the database has answers an error.
- The page and the pointer map of a free page are checked before it is used, where there is a map. Without one, a
  change refuses a page it uses itself only where it would take that page as free or write the freelist into it. Every
  other page in use that a freelist names goes unnoticed, as in SQLite.
- An overflow chain that comes back to itself, or names a page on the way from the root to its cell, is an error before
  a page of it becomes free or is written over. A write of a part looks at the pages up to its end alone. `clear_tree`
  and `drop_tree` find it as they come to that page, with a rollback due. One that names a page of another
  entry or tree goes unnoticed, as in SQLite.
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
