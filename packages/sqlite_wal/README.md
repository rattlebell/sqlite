# @rattlebell/sqlite_wal

The write-ahead log under the port of [SQLite](https://sqlite.org) to Rattle: a file beside the database that takes the
pages of each transaction, so that the database file itself changes only at a checkpoint. It reads and writes the
[format of SQLite](https://sqlite.org/walformat.html), recovers what a crash left, and gives each transaction the
database as it was when the transaction began. Several connections share one log and its index `<database>-shm`, also
those of other processes and of programs with the C library: they read while one of them writes. Every fault is an `Err`,
never a panic, and no error holds a path or content.

Most callers want `rattlebell__sqlite_pager`, which drives this package for a database in WAL mode.

The section below says what its proofs cover. The functions of the API are partial, so a `#[total]` caller cannot call
them yet.

## What is proven

`bell check` proves these claims in the words of `specs/`. The contracts in `src/core/` state what one function does,
and the lemmas in `lemmas/` what follows for a whole log. Of the checksum (`checksum.rt`):

- The checksum of any bytes, in either byte order and from any two sums on, is the one that
  [the format](https://sqlite.org/fileformat2.html#checksum_algorithm) states. The format has none for bytes whose count
  is no multiple of 8: here the fewer than 8 at the end add nothing.
- It is the same for bytes added in two parts as for all at once, where the count of the first is a multiple of 8.
- The numbers of 32 bits, in the log and in its index, are read as the bytes at the given offset state them, and written
  there without a change to any other byte. They read back as they were written, and no such read or write goes past the
  end of the bytes.

Of the header of a log and of its frames (`log/format.rt`), for any bytes:

- A header is valid exactly where its magic number, the size of its pages, and its checksum are those of
  [the format](https://sqlite.org/fileformat2.html#wal_file_format). One that is valid and of another version is
  `WalFault::UnknownVersion`, and every other one is no log.
- A frame is valid exactly where it is there whole, repeats the salts of the header, names a page, and states the
  checksum that goes on from the header over each frame before it to its own.
- What is written of a header and of a frame is valid, and says the same when it is read, but for the bytes that each
  page keeps free at its end: a log states nothing of them, so a header that is read has none.

Of a recovery (`log/recovery.rt`), for any bytes behind the header:

- The frames that count are the longest run of valid ones from the first on, up to the last of them that commits. No log
  counts more than 2^32 - 1 frames. A recovery that begins behind the commits it knows adds the ones behind them in the
  same way.
- No bytes behind a commit change what counts up to it. They add to it only where they hold valid frames that go on from
  it, up to one that commits, and never behind a frame that is not valid. So what a crash leaves of a transaction counts
  as never written.

Of the list of the pages that the frames of a log hold (`log/page_frames.rt`):

- The frame that is looked up for a page is the last one with that page at or before a given frame, and it is `None`
  exactly where no frame up to that one holds the page.
- Frames that are appended behind the given one change no such answer. So what others commit later changes nothing for
  a transaction that looks up to the frame it began with.
- An appended frame gets the next number, up to the 2^32 - 1 frames a log can count, and a cut leaves the frames before
  it as they are.

Of the transaction of a connection (`state.rt`):

- It finds a page in the last frame with it up to the last commit that the connection knows, and behind that among its
  own frames once it writes. One that began while the database file had the whole log finds no page in the log until it
  writes some itself.
- The right to write, another mark, its own commit, and the end of its writing where it wrote nothing change nothing of
  what it sees.
- It writes behind the last commit only where the connection knows the page of each frame up to that, and starts a log
  anew only where that has no commit. The pages of a log with one keep their size.
- A rollback leaves the header and the frames of the last commit, whatever the transaction wrote, and ends what it may
  write. Where the index may tell of the commit that is undone, it gets the header of the last one back before the
  log loses a frame.

Of what such a transaction writes into the log (`writer.rt`):

- Before its first frame the log gets its header, or is cut behind the last commit where a frame of this log stands, and
  where anything does as long as the connection has made no file ready. A cut comes again with its sync until both are
  done. Where the transaction ends before that, the next step above `WalSync::Never` makes the log durable first.
- A page goes over the last own frame that has it, or into the frame behind the last one. So nothing it writes touches a
  byte up to the last commit, and nobody who reads that loses a page.
- The header of a new frame is valid, and that of the last page of a commit carries the mark that commits, unless the
  page of a frame before it was overwritten. Then it is all zeros, which no reader takes for a frame.
- A commit first writes the header of each frame again from the first one that does not fit to the last, each once and
  with the mark in the last alone. Then it makes the log durable with `WalSync::Commits`, and then it tells the index.
- Behind a page, a header that is written again, or a sync of the commit that failed there is no next step: only a
  rollback goes on. That cuts the log to just the frames of the last commit wherever the commit had begun, and leaves
  the file as it is where none had.

Of the levels and the pauses (`sync.rt`, `retry.rt`):

- A file is made durable between two steps that rest on each other at every level but `WalSync::Never`, and at each
  commit with `WalSync::Commits` alone.
- A begin waits before at most 100 tries. No pause is shorter than the one before or longer than 323 ms, and all of them
  take 10,002 ms.

Of the plan of a checkpoint (`checkpoint_plan.rt`):

- It copies the last frame of each page behind the frames that the database file has already, up to the frame it is
  given as the last one that no reader forbids: each page once, in the order of the pages, and none that the last
  commit cut off.
- With these copies the file has each page of the database as of that frame, if it had each page without a copy as of
  the frames before. What it holds of a page with a copy does not matter, so that may be what a checkpoint left that a
  crash ended in the middle.
- A transaction that looks up to that frame or a later one finds each page with a copy in the log. So it sees the same
  whichever of the copies are written.
- A database that is larger than the file, the frames of the log, and 65536 bytes account for is
  `WalFault::PageCount`, and nothing is copied.

Of a power loss, in the words that [`sqlite_vfs`](../sqlite_vfs/README.md#words-for-a-crash) has for what one leaves of a
file, where a write that no sync followed can be there, be missing, or be torn between two sectors (`lemmas/Crash.antt`):

- The commits that a sync of the log made durable are there whole, where every change since then stands behind them. A
  recovery finds them, and behind them only valid frames, up to one that commits.
- A page that the database file held whole at its last sync has the bytes that it had then, where each write since lies in
  the place of one other page, whole or cut off, and no change of the size cuts the page off. So whichever pages a
  checkpoint was copying, and wherever it ended, the file has each other page as before, which is what the plan of the
  next checkpoint needs.

Both hold behind a killed program too: its changes are all there, the last one up to where the kill cut it off, and a
power loss can leave the same, which is `kill_is_ordered` in the laws of `sqlite_vfs`.

Of a crash while a transaction writes into a log whose file is ready for it, where each step is done before the writer
gets the next one (`lemmas/CommitCrash.antt`):

- A power loss at any moment leaves the last commit before the transaction or its own, and nothing between them, where
  all that was written to the log before was durable when the transaction began. That holds at every level, and also in
  the middle of a write, behind a kill there, and while a rollback cuts the log.
- Behind a kill between two steps, a recovery finds the last commit before until the frame that commits is whole in the
  file, and the new one from then on, at every level.
- With `WalSync::Commits` no power loss takes back a commit once the writer tells the index of it.
- Once a rollback has cut the log and the sync of that cut is done, no power loss brings back what it undid, also where
  a write of the transaction had failed partway.
- The file is ready for the next transaction behind such a cut, behind one that a writer makes before its first page, as
  a new log, and behind a commit. Where the level syncs that step, nothing in the log waits for a sync any more. So with
  `WalSync::Commits` these claims hold for any number of transactions, one after the other.

The first of these claims rests on an assumption about the checksums that no proof can give, since different bytes can
have the same one: where frames behind the last commit pass theirs, up to one that commits, they stood there just so at
one moment of the transaction. So nothing passes by chance that is torn, that is an image behind the header of another
one, or that is an old block of the disk.

Of the index beside the log, for any bytes that it holds:

- Its header (`index/header.rt`) counts only where the two copies of it are the same, somebody has written it, and its
  checksum is right. Nothing of any other is taken, which is `None`. One that counts and is of another version is
  `WalFault::UnknownVersion`. One with an unused number, a flag, a page size, or a last page that
  [the format](https://sqlite.org/walformat.html#the_wal_index_header) does not have, or with a frame and no database,
  is `WalFault::DamagedIndex`.
- What is written of a header reads back the same, where one with a frame states a database, as each commit does.
- The read mark that a transaction shares (`index/marks.rt`) is the greatest of the four up to the frame that it reads
  to, the last one of several, and it is `None` exactly where all four lie above that frame.
- The count of the frames that the database file has (`index/counts.rt`) is raised one byte at a time. Where it is not
  above the new count before, it is not above it between two of these writes either. Behind the last it is the new
  count, and no other byte of the index has changed.
- Each frame of a log has its entry in exactly one of the regions that the index is made of (`index/segment.rt`). The
  places of their page numbers and of their hash slots are those of
  [the format](https://sqlite.org/walformat.html#wal_index_hash_tables).
- The page numbers that are written for frames read back the same. Bytes with a 0 in place of a page, or with a number
  that is cut off, are `WalFault::DamagedIndex`.
- A region that takes frames keeps those it had, and takes no more than it has room for. Each new one goes into the
  first empty hash slot from that of its page on (`index/slots.rt`). So the lookup that the format describes finds each
  frame of the region that holds a page, and ends.
- The writes that turn the hash slots of a region from one table into another (`index/passes.rt`) end with the new table
  and change nothing else in the index. Whatever bytes of a write another program sees before its others, each slot
  holds its entry of before or of after, or where the two differ one above every entry that a region has, which a lookup
  passes over.
- So while a commit adds its frames, and before that while it takes out what a writer that crashed left, the lookup
  finds each committed frame that holds a page, meets nothing else but entries behind the committed ones, and ends. For
  what was left this assumes that it has the slots of the committed frames as they were, entries behind them alone in
  others, and an empty slot.
- The same holds for the frames that a reader relies on while a recovery writes, under the same assumption on what it
  found, and where some slot is empty both in that and in its new table.
- A commit writes the numbers of its pages, then these slots, and then zeros over what a writer left behind them
  (`index/segment.rt`). A recovery writes the same for all frames of a region, from the table that the index has to the
  new one at once.

None of these functions panics, and each ends. The one exception is the place of a frame in the file, since frames are
counted from 1 and there is none for 0.

The contracts and the lemmas behind these claims speak of the hidden module `core`, so both may change with any
version.

Not proven, only tested:

- That the loop in `src/recovery.rt` gives a recovery the bytes that the claims on it assume: those at the offset it
  asks for, as many as a frame has or as are left, until the log ends. And that the commits which `core/state` hands to
  a recovery as known are still those of the file.
- What a crash leaves before the file is ready for a transaction: while a new log gets its header, and while the cut
  behind the last commit has no sync.
- What a power loss leaves where something in the log still waits for a sync as a transaction begins. Below
  `WalSync::Commits` that is each commit since the last sync. At `WalSync::Never` it is also the header of a new log and
  the cut of a rollback, so there a commit older than the last one can come back, and one that was undone.
- That a connection which still has the index behind a kill goes by that in place of the file. So it goes on from the
  commit before where the writer had not told the index of the new one, although a recovery would find that.
- That the file is ready in any other case where the writer finds nothing to cut, such as behind a writer that crashed,
  since it looks at the first frame behind the last commit alone. That no frame of an older log has the salts of a new
  one.
- That a writer does each step in the order that it gets them, and tells of it once it is done (`src/commit.rt`). That a
  reader and a checkpoint read a page where its frame has it, and the salts of a log that starts anew
  (`core/log/format`).
- That a connection takes the header of another commit only at a begin or while it has no transaction, and one of a log
  that starts anew only where its transaction finds no page in the log (`src/begin.rt`, `src/commit.rt`).
- The header that a recovery and a new start of the log give the index, and whether two headers tell of the same commit
  (`core/index/header`). The marks that a recovery and a new start leave (`core/index/marks`), and the lock that keeps
  what a transaction reads in its place (`core/index/lock`).
- That another program sees the writes of the index in the order that these functions give, and which frames of which
  regions a commit and a recovery hand to them (`src/shared_index.rt`). That a commit takes out what a writer left
  wherever there is something: it looks at one page number behind the committed frames for that. That what a crash left
  in the hash slots is as the claims on them assume, with an empty slot that a recovery does not fill.
- That the entries of a page rise from its own hash slot on. The C library relies on it: it takes the last one that it
  meets, where the format asks for the greatest.
- That a connection builds an index anew whose header does not count (`src/begin.rt`).
- That the frame a checkpoint is given lies at or before the mark of each open transaction, that it writes each copy to
  the place of its page, and that it raises the count of the copied frames only once the copies are written
  (`src/checkpoint.rt`). A commit that makes the database larger has to hold each page it adds, which is up to the
  caller: else the file keeps what it has of a page that an earlier commit cut off.
- That above `WalSync::Never` a log starts anew only once the database file durably has all of it (`src/commit.rt`), and
  that a checkpoint syncs the log before it copies from it. A commit that failed, or whose program was killed before the
  answer, can stand in the log and not in the index: the next writer replaces it, also where it was durable.
- Everything that reads or writes a file.

That the files of `specs/` say what the format says is for a reader to compare.

What this README says of a whole log also rests on what no proof here can show: that a file gives back what was written
to it, that it is durable once a sync of it succeeded, that a power loss leaves of the changes since then what the words
of `sqlite_vfs` say, that every program that shares the log takes the locks, that it sees the writes to the index in
their order, and that no torn or older frame has a checksum that fits by chance, nor a damaged header of the index that
is the same in both copies.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{PageGeometry, PageNumber, PageSize};
use rattlebell__sqlite_vfs::{MemoryVfs, OpenMode, SharedVfs};
use rattlebell__sqlite_wal::{CheckpointMode, IndexPlace, Wal, WalSync};

let vfs: SharedVfs = Arc::new(MemoryVfs::new(1, 0));
let mut database = vfs.open("/notes", OpenMode::ReadWriteCreate).unwrap();
// Each connection holds the shared lock on the database file by now.
let open = || Wal::open(vfs.clone(), "/notes-wal", "/notes", IndexPlace::Shared("/notes-shm")).unwrap();
let (mut writer, mut reader) = (open(), open());

let geometry = PageGeometry::new(PageSize::new(512).unwrap(), 0).unwrap();
let page = PageNumber::new(1).unwrap();
reader.begin_read().unwrap();
writer.begin_read().unwrap();
writer.begin_write().unwrap();
writer.prepare_pages(&mut database, geometry, WalSync::Commits).unwrap();
writer.commit(&[(page, &[7; 512])], page).unwrap();

// Each transaction sees the last commit before its begin, and its own.
assert_eq!(writer.read_page(page).unwrap(), Some(vec![7; 512]));
assert_eq!(reader.read_page(page).unwrap(), None);
writer.end_read().unwrap();
reader.end_read().unwrap();
assert!(reader.begin_read().unwrap());
assert_eq!(reader.read_page(page).unwrap(), Some(vec![7; 512]));
drop(reader);

let outcome =
    writer.checkpoint(&mut database, CheckpointMode::Truncate, WalSync::Commits, &mut || false).unwrap();
assert!(!outcome.is_busy);
assert_eq!(database.size(), Ok(512));
// The last one holds the exclusive lock on the database file by now.
writer.close(&mut database, WalSync::Commits).unwrap();
```

With `Arc::new(LinuxVfs)` in place of the memory, the same code works on files of Linux.

## API

- `Wal`, the log of a database as one connection has it, with one transaction at most.
  `Wal::open(vfs: SharedVfs, path, database_path, index: IndexPlace) -> Result<Wal, VfsError>` opens the log and then its
  index, creates an empty file where one is missing, and looks at no content yet. So the log is there already where the
  index is refused. It holds open files, so it has no comparison and no `Debug`. Dropping it gives up its locks and
  leaves the files as a crash would, which loses no commit; `close(database, sync)` copies everything into the database
  file and deletes the log and its index.
  - Reading: `begin_read() -> Result<bool, WalError>` begins a transaction that sees the last commit until `end_read()`,
    and tells whether somebody else changed the log since the last begin, so that no page read before counts any more.
    `read_page(page) -> Result<Option<Vec<u8>>, WalError>` gives `None` where the database file has the page.
    `last_page(file_size) -> Result<Option<PageNumber>, WalError>` gives the last page of the database, or `None` where
    the size of its file counts, which has `file_size` bytes.
  - Writing: `begin_write()` takes the right to write, which one connection has at a time, and the read mark that a
    writer needs. Others refuse nothing behind it. `prepare_pages(database, geometry, sync)` makes the log ready, and
    starts it anew where it can. Then `append` writes pages before the commit, which the transaction may write again,
    and `commit(pages, last_page)` or `roll_back()` ends the writing. The transaction reads on after both, and may write
    again from `begin_write` on. One that prepared nothing leaves the log as it was.
  - Checkpoints: `checkpoint(database, mode, sync, wait)` gives a `CheckpointOutcome { is_busy, frame_count,
    backfilled }`. Above `Passive` it calls `wait` while a transaction is in its way, and goes on without that lock from
    the first `false` on.
  - `frame_count` and `page_size` tell of the committed frames as the connection last saw them.
- `IndexPlace`: `Shared(path)`, the file that all connections share, or `Private`, the memory of one connection alone.
- `WalSync`: `Never`, `Checkpoints`, `Commits`, which are `PRAGMA synchronous` `OFF`, `NORMAL`, and `FULL` with `EXTRA`.
- `CheckpointMode`: `Passive`, `Full`, `Restart`, `Truncate`, and `Noop`, which copies nothing, as `PRAGMA
  wal_checkpoint` names them.
- `WalError`, with `Display`:
  - `Vfs`, a fault of the file system, and `Fault(WalFault)`, a log or an index that nobody can use.
  - `Busy`: another writer or checkpoint is in the way, or for `checkpoint` and `close` a transaction of this
    connection. `Recovering`: another connection recovers the log. `Protocol`: `begin_read` or `begin_write` found no
    moment for its locks in 100 tries, about 10 seconds. Each can be tried again.
  - `Stale`: somebody committed since the transaction began, so it has to end and begin again before it writes. So does
    one whose `prepare_pages` failed in the middle of a new start of the log.
  - `ReadOnly`: the log or its index can only be read. `NeedsWrite`: the index has to be repaired by somebody who can
    write it.
  - `NoTransaction`: the call needs a transaction that is not open, or one that still can write.
- `WalFault`: `UnknownVersion`, `PageSize`, `PageCount`, `TooManyFrames`, `DamagedIndex`.

Every public type but `Wal` has the lawful `Eq`, `Ord`, and `Hash`.

## Assumptions and limits

- **The caller locks the database file.** It holds the shared lock from before `open` until after the drop. Whoever gets
  the exclusive lock knows that nobody else has the log, and may `close` it. This package takes the locks of the index
  alone, and `close` does not ask for the one on the file.
- **A connection that has the database for itself** gives `IndexPlace::Private` and holds the exclusive lock from
  before `open` until after the drop. There is no `<database>-shm` then, as in SQLite under `PRAGMA locking_mode =
  EXCLUSIVE`.
- **What programs may share a log** is what the README of `sqlite_vfs` says of `SharedMemory`: a local file system of
  Linux, and never this package and the C library in one process.
- **A reader holds checkpoints back.** Nothing it may still ask the database file for is copied over, and the log
  starts anew only once nobody reads it, so a transaction that never ends lets the log grow. A writer counts as a reader
  from its begin on, until `end_read`. One that began while the database file had the whole log holds two of the reader
  locks from `begin_write` on, that of the file and that of a read mark, and only the mark once it writes pages.
- **Files that can only be read.** With an index that somebody else keeps, such a connection reads like any other. Where
  nobody keeps it, it reads the log from its start by itself. Its lock then keeps every checkpoint back.
- **What a crash leaves.** A commit counts once its last frame is in the file whole. A torn frame, a wrong checksum, and
  a frame of an older log end the log there, as in SQLite. A crash of a program loses no commit, and the others go on:
  the next one that needs it takes out what the program left. A power loss loses none with `WalSync::Commits`; with
  `Checkpoints` it may take back the newest ones, each as a whole; with `Never` it may damage the database.
- **The level may change from one call to the next.** The first `prepare_pages`, `checkpoint`, or `close` above `Never`,
  also behind an `open`, makes the log and then the database file durable. So from its `Ok` on, no power loss takes back
  or damages what was written before it, whatever level wrote that, until something is written with `Never` again. A
  connection knows its own level alone: what another one writes with `Never` beside it can damage the database of both.
- **A write that failed ends the writing.** The log may then hold a part of a page, which a commit would make valid. So
  once an `append` failed to write a page, `append` and `commit` answer `NoTransaction` until `roll_back` or `end_read`,
  as after a `commit` that failed.
- **A commit that failed can be undone.** `roll_back` cuts its frames out of the file, where SQLite leaves them, because
  a crash would else bring back a transaction the caller was told is undone. Where that fails too, drop the `Wal`: the
  next begin tells whether the commit counts.
- **What a crash took back stays gone.** Before the first frame of a transaction the file is cut behind the last commit
  where a frame of this log stands there, and where anything does the first time a connection writes. SQLite leaves what
  is there, and a transaction that writes the same bytes as the first lost frame then makes the lost ones behind it valid
  again. Where the sync of that cut failed, both are done again, since a power loss may still take the cut back.
- **`close` makes the deletion of the log durable**, unless `sync` is `Never`. SQLite does not. An old log that comes
  back after a power loss would be played over newer pages.
- No savepoints: the caller keeps the older images and appends them again. A page a transaction wrote twice is in the
  log once.
- The automatic checkpoint is up to the caller, who knows when a transaction is over: `frame_count` against 1000 is the
  rule of SQLite.
- Each connection keeps the page of each frame in memory, a few dozen bytes for each, so the size of the file bounds it.
- A log that gives the database many more pages than the file and the log hold is `WalFault::PageCount` at the
  checkpoint, as in SQLite, and also at `last_page`, before a caller takes the number as a bound for its memory.
- A write of a frame is assumed to leave its neighbours whole on a power loss, as the README of `sqlite_vfs` says.

## License

Apache License 2.0, see [LICENSE](LICENSE).
