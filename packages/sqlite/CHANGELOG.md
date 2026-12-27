# Changelog

What changed for a user of `rattlebell__sqlite` in each release, the newest first.

## 0.1.0

### Features

- add the package rattlebell__sqlite (#66)
- carry out every PRAGMA, and bound what a hardened connection takes (#74)
  - Every PRAGMA of the default build of SQLite answers and acts, `journal_mode` into WAL mode and out of it among them.
  - `Settings` has a field for each of them that a program can want from the start, such as `locking_mode`,
    `max_page_count`, `secure_delete`, and `temporary_storage`. `Settings::journal_mode` changes the file as the PRAGMA
    does, also into WAL mode, which was `ErrorKind::Unsupported`.
  - `Settings::hardened()` and `Connection::harden()` look through a file before the first statement that uses it, and
    bound the instructions of a statement and the bytes of the temporary files. `Settings::checks_database`,
    `Limits::run_instructions`, and `Limits::temporary_bytes` are these three.
  - `Flag` has the new variants `QueryOnly`, `CountChanges`, `ReadUncommitted`, `CellSizeCheck`, `FullSync`,
    `CheckpointFullSync`, and `EmptyResultCallbacks`.
- carry out ATTACH, DETACH, and VACUUM (#74)
  - All three were `ErrorKind::Unsupported`. `VACUUM` gives a database the page size and the auto-vacuum mode that a
    PRAGMA asked for before, and `VACUUM INTO` writes a copy.
  - So a statement can open, create, and write other files now. `Limits::attached` says how many databases it may
    attach, 10 by default, and is 0 with `Settings::hardened()` and behind `Connection::harden()`, where neither ATTACH
    nor `VACUUM INTO` reaches a file.
  - `Flag::AttachCreate` and `Flag::AttachWrite` are on by default. Without them ATTACH creates and writes no file.
  - `Settings::attaches_uris` takes a URI behind ATTACH and `VACUUM INTO`, which is a path without it.
- let a program add functions, collations, and modules, and bound statements by an authorizer (#76)
  - `Connection::add_function` takes a function of a row, of a group, or of a window, `add_collation` an order of texts,
    and `add_module` a module of virtual tables. `remove_function`, `remove_collation`, and `remove_module` take them
    out again. They get and give UTF-8, whatever the encoding of the database is.
  - `Connection::set_authorizer` has a closure asked for each access of a statement as it is prepared, and for the
    ATTACH of a VACUUM as that runs.
  - The types that these name are exported, such as `FunctionDefinition`, `Module`, `HostStatement`, and `Access`.
- tell a program of its statements, let it end them, and count what they do (#76)
  - `Connection::set_update_hook`, `set_commit_hook`, and `set_rollback_hook` take closures that hear of each changed
    row, refuse a commit, and hear of a rollback. `set_progress_handler` is asked as a statement runs, and
    `set_busy_handler` takes the place of `Settings::busy_timeout`.
  - `Connection::set_trace` tells the text, the time, the rows, and the result of each run as a `TraceEvent`.
  - `Connection::interrupt_handle` gives an `InterruptHandle`, by which any thread ends what runs, also a wait for a
    lock, as `ErrorKind::Interrupted`.
  - `Statement::counters`, `Statement::reprepare_count`, and `Connection::cache_counters` say what a statement and the
    page caches did.
- copy a whole database into another one, into bytes, and out of them (#77)
  - `Backup` puts a database of one connection in place of that of another one, in steps or at once with `run`, while
    others go on to use the source. The destination stays the old database until the last step.
  - `Connection::serialize` gives the bytes that the file of a database would have, and `Settings::image` opens a
    database in memory that begins as such bytes, as `DatabasePlace::Image` does among other settings.
- read and write a large value in parts (#77)
  - `Connection::open_blob` opens a text or a blob of a row as a `Blob`, which has `length`, `read_at`, `write_at`,
    `move_to`, and `close`, and is `Read`, `Write`, and `Seek`. `BlobPlace` names the value, and `BlobAccess` says
    whether it is written.
  - `ErrorKind::Aborted` stands for a blob whose row was changed too, so its text says that another statement took away
    what it was using.
- use one database in WAL mode from several connections (#84)
  - Any number of connections, processes, and programs with the C library share it, where one had it alone. Readers go
    on while one writes, each on its snapshot.
  - Where another connection committed since a transaction began to read, its first write is `ErrorKind::Stale`, with
    the code 517. No other try helps, so begin it anew, or begin with `TransactionMode::Immediate` from the start.
  - The way out of WAL mode is `ErrorKind::Busy` while another connection is open that has used the database.
  - The code 15, `locking protocol`, is `ErrorKind::Busy`, which was `ErrorKind::Internal`: the others left the call no
    moment for its locks, so try it again later.
- say as values which constraint was broken (#91)
  - `Error::broken_constraint` gives a `BrokenConstraint` with the kind, the table, the columns, and the name of the
    index or of the CHECK, or the condition of a CHECK without a name. The message and the code stay as they were.
  - `ConstraintKind::Restrict` is a foreign key that `ON DELETE RESTRICT` or `ON UPDATE RESTRICT` keeps, which was
    `ConstraintKind::Trigger`, as a trigger that calls `RAISE`. Its code stays 1811.
  - `ConstraintKind` is `#[non_exhaustive]`, so a `match` over it needs an arm for the rest.
- lock every attached database in one transaction (#93)
  - `BEGIN IMMEDIATE` and `BEGIN EXCLUSIVE` take the lock of each database, so a lock on a second file can keep other
    processes out. Both failed while a database was attached.
  - A transaction still changes one database beside the temporary one. The statement that would change a second one is
    the new `ErrorKind::SeveralDatabases`, which was `ErrorKind::Failed`, and what a savepoint takes back does not
    count.
- read the rows of a PRAGMA as a table (#94)
  - `SELECT name FROM pragma_table_info('book')` and its kin were `no such table`. There is one for each PRAGMA that
    SQLite has as a table, with the hidden columns `arg` and `schema`, also with a column of another table as its
    argument.
  - `pragma_optimize` is `ErrorKind::Unsupported` where its mask asks for an ANALYZE, which SQLite runs within the
    SELECT.
- tell a log that needs write access from a missing file (#92)
  - `ErrorKind::LogNeedsWrite` stands for a database in WAL mode whose files `-wal` and `-shm` the user may not create
    or write, where a connection cannot read without them. It was `ErrorKind::CannotOpen`, as for a missing file, or
    `ErrorKind::ReadOnly`. Where there is no `-wal`, the code is 1544 as in SQLite, which was 14.
- tell a folder that takes no journal from a missing file (#92)
  - A write is `ErrorKind::ReadOnly` where the user may write the file, but may not create the journal beside it. It was
    `ErrorKind::CannotOpen`. As in SQLite, the code is 1544, or still 14 where nobody may, as in an immutable folder.
  - Outside of WAL mode an empty `-journal` or `-wal` that the user may not read keeps nobody from the database. A
    `-journal` that a crash left is `ErrorKind::ReadOnly` with the code 776 for a connection that only reads and may not
    read it. All of them were `ErrorKind::CannotOpen`.
- hold the file system apart from the settings, and share a database in memory (#95)
  - `Connection::open_on` takes the settings and a file system, which `Settings::vfs` was before. `open_with` is over the
    files of Linux alone and `#[unconfined]` now. `Settings::default`, `hardened`, and `image` are confined, so a
    confined program builds its settings from them.
  - `DatabasePlace::from_uri` reads a path, `:memory:`, or a URI and opens nothing. It is in the place of
    `Settings::from_uri`, and fits any settings, such as those of `Settings::hardened()`. `mode=ro` without a file is
    `ErrorKind::Unsupported`, and ATTACH and `VACUUM INTO` follow it, where it was lost without a word.
  - Connections over clones of one `MemoryVfs::with_clock_of` share the databases in it, by the clock and the random bytes
    of the machine.
- compile in place where the stack is deep enough (#98)
  - `spawn_with_deep_stack` starts a thread of the program with a stack of 16 MB. A connection on it starts no thread to
    compile a text or to read a schema, which costs about 35 microseconds each time elsewhere.
  - At most 16 statements run within each other, such as those of `fts5` over a content that is a virtual table, where
    100 did. The next one is `ErrorKind::Failed` with `statements nested too deep`. So no file and no text needs more
    than the 512 kB of stack that the README asks for, where 100 took up to 1.8 MB.
- end the transaction with a full disk where SQLite does (#97)
  - A full disk, a database at its `max_page_count`, and a value that is too long take the whole transaction with them,
    unless the statement can write several rows and fail by itself. The transaction went on without the statement, also
    where the program had to take it for lost with SQLite.
- make a connection as new for the next one who uses it (#99)
  - `Connection::reset` rolls back, detaches, drops the temporary tables, takes back what a PRAGMA set, gives up a lock
    that `locking_mode` kept, and sets the counters to 0. The page cache, the schemas, and the compiled statements stay.
    It waits for no lock of another connection.
  - `Rows::is_read_only` tells whether the statement that runs changes no database.
- let the public types grow without breaking a program (#100)
  - `Column`, `ColumnFault`, `CommitError`, `DatabasePlace`, `Flag`, `ParameterList`, `RowChange`, and `TraceEvent` are
    `#[non_exhaustive]`, with those of the packages below that a program is given: a `match` over such an enum needs an
    arm for the rest, and a pattern of such a struct ends with `..`. "Types that can grow" of the README gives the rule,
    and says why the others are closed.
  - `Flag::ALL` is a `&'static [Flag]`, which was an array of 26, so that one more flag breaks no program. A `for` over
    it gives a `&Flag`.
  - `ColumnConstraint`, which `IndexQuestion::constraints_on` gives, and `StatementMemory`, which `FunctionContext::new`
    takes, are exported.
