# @rattlebell/sqlite

[SQLite 3](https://sqlite.org) for a program in Rattle, with no C. It opens the files of SQLite, runs its SQL, and gives
the rows as types of the program:

```rust
use rattlebell__sqlite::{Connection, Error};

/// Adds a book to the shop in the file at `path`, and gives the title and the number of each one in stock.
fn stock_books(path: &str) -> Result<Vec<(String, i64)>, Error> {
    let connection = Connection::open(path)?;
    connection.execute("CREATE TABLE IF NOT EXISTS book (title TEXT, stock INTEGER)", ())?;
    connection.execute("INSERT INTO book (title, stock) VALUES (?, ?)", ("Emma", 2))?;
    let mut books = Vec::new();
    for row in connection.query("SELECT title, stock FROM book WHERE stock > ?", (0,))? {
        books.push((row.get::<String>("title")?, row.get::<i64>("stock")?));
    }
    Ok(books)
}
```

- **SQL is not whole yet.** What this version cannot do is an error of the kind `ErrorKind::Unsupported`, never a wrong
  answer. "What is not there yet" below says more.
- **No call here yields.** An async program gives the connection a thread; "Threads and async" below shows how.

This is an independent port of SQLite to Rattle, not affiliated with or endorsed by the SQLite project, and SQLite is a
trademark of its owners.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet. Three calls are
`#[unconfined]`, since they work on the files of Linux: `Connection::open`, `open_in_memory`, and `open_with`. Everything
else is confined, `Settings` and `DatabasePlace` with it, so a confined program opens its connections by
`Connection::open_on` over a `Vfs` that it was given or a `MemoryVfs`.

## Statements

`Connection` has a call for each number of rows. Each takes one statement and its values:

- `execute` runs a statement to its end and answers how many rows it changed itself: 0 for one that is no INSERT,
  UPDATE, or DELETE.
- `query` gives all rows as a `Vec<Row>`, up to `Limits::result_bytes`, 256 MB by default. More is
  `ErrorKind::TooLarge`.
- `query_first` gives the first row, or `None`, and ends the statement.
- `stream` gives the rows one by one, however many there are, as the iterator `Rows`.
- `run_script` takes a text of any number of statements without values, such as a migration, and stops at the first one
  that fails. What ran before stays, unless a transaction is around it.

A second statement in one of the first four is an error, so a text that somebody made longer does not run in part.
A text without a statement does nothing.

```rust
fn total_stock(connection: &Connection) -> Result<i64, Error> {
    let mut total = 0;
    for row in connection.stream("SELECT stock FROM book", ())? {
        total += row?.get::<i64>("stock")?;
    }
    Ok(total)
}
```

`prepare` gives a `Statement` with the same calls, for one that runs often or whose `columns()`, `parameter_count()`,
`parameter_name(number)`, or `is_read_only()` a program asks. It is hardly faster: the other calls keep what they
compiled as well, `Settings::cached_statements` of them, by their exact text. So write a value as a parameter, not into
the text, and the text stays the same. A few values decide the way to the rows, such as the pattern of a LIKE over an
index, and a run with another one of these compiles the text again.

### Parameters

**A value belongs into a parameter, never into the text**, since a text that holds one of a stranger runs what the
stranger wrote. The values are `()`, a tuple of 1 to 16 of them, `&[Value]`, `Vec<Value>`, `[Value; N]`, or `Named`:

```rust
fn find_stock(connection: &Connection, title: &str) -> Result<Option<i64>, Error> {
    let title = Named::new([(":title", Value::from(title))]);
    let row = connection.query_first("SELECT stock FROM book WHERE title = :title", title)?;
    row.map(|row| row.get("stock")).transpose()
}
```

Each parameter needs a value and each value a parameter, else the call is `ErrorKind::Parameters`. SQLite takes NULL for
one that is missing.

### Rows

`row.get(name)` and `row.get_at(number)` give a column as any type that is `FromValue`: the integers, `f64`, `bool`,
`String`, `Vec<u8>`, `Value`, and an `Option` of each for a column that can be NULL. No read loses a part of a value: an
integer beyond the type, a real for an integer, and a text that is not UTF-8 for a `String` are each
`ColumnFault::WrongType`.

Texts are UTF-8 at this surface, whatever the encoding of the file. A file can hold one that is not valid; `Value::Text`
has its bytes.

### Several statements at once

Every statement borrows the connection shared, so a program can write while it reads:

```rust
fn mark_empty(connection: &Connection) -> Result<u64, Error> {
    let rename = connection.prepare("UPDATE book SET title = ? WHERE title = ?")?;
    let mut renamed = 0;
    for row in connection.query("SELECT title FROM book WHERE stock = 0", ())? {
        let title: String = row.get("title")?;
        renamed += rename.execute((format!("{title} (sold out)"), title))?;
    }
    Ok(renamed)
}
```

With `stream` in the place of `query` that works too, but the rows then meet what is written where they did not come by
yet, as in SQLite. As long as a `Rows` is not at its end it holds a lock on the file, so no statement of this connection
drops the table. With a rollback journal no other connection commits meanwhile, and in WAL mode others do, while the log
grows. Take it to its end or drop it.

A schema that changes, also by another connection, is no matter: a run compiles its statement anew. The columns of a
`Rows` are those of its run.

### Large values in parts

`open_blob` opens one text or blob of a table, and a `Blob` reads and writes parts of it without the whole in memory.
Its length stays, so make a new value as long as it shall be with `zeroblob`, and then write it:

```rust
/// Stores the cover of a book, of `length` bytes in all, piece by piece.
fn store_cover(
    connection: &Connection,
    title: &str,
    length: i64,
    pieces: impl Iterator<Item = Vec<u8>>,
) -> Result<(), Error> {
    connection.execute("INSERT INTO cover (title, image) VALUES (?, zeroblob(?))", (title, length))?;
    let rowid = connection.last_insert_rowid()?;
    let place = BlobPlace { database: "main", table: "cover", column: "image", rowid };
    let mut image = connection.open_blob(place, BlobAccess::ReadWrite)?;
    let mut offset = 0;
    for piece in pieces {
        image.write_at(offset, &piece)?;
        offset += piece.len() as u64;
    }
    image.close()
}
```

- **The bytes are those of the file**, so a text is in the encoding of the database, and nobody looks whether a write
  leaves a valid one.
- **A part costs its own pages.** The first way to a part goes along the pages before it, since each names the next, and
  the blob knows these from then on. A write goes in place. Bytes past the end are an error and change nothing.
- **It is a stream too**, by `Read`, `Write`, and `Seek` of `std::io`, which ends where the value does.
- **What it opens:** a table with rowids and without a generated column, and to be written only a column that no index
  uses, and no foreign key while `Flag::ForeignKeys` is on. No CHECK, no trigger, no counter, and no authorizer hears of
  it, so keep the names of the place from a stranger.
- **A change of its row ends it**, whichever column that writes, and so do a DELETE of the row and a rollback. Each call
  is `ErrorKind::Aborted` from then on. Other rows and other blobs may change, and `move_to` goes on to another row.
- **It holds a transaction open** as a `Rows` does. While one that writes is there, `COMMIT`, `SAVEPOINT`, and `RELEASE`
  are `ErrorKind::Busy`; one that reads leaves them alone. Beside either, `DETACH` of its database, `VACUUM`, and `DROP
  TABLE` are refused, and on a table that is written also `CREATE INDEX`, `ADD COLUMN`, and `DROP COLUMN`. Other changes
  of the schema leave it open, unless they write its row anew.
- **Outside of a transaction `close` commits the writes**, which the commit hook is asked for, and tells where that
  fails. Behind a rollback, also that of an `INSERT OR ROLLBACK` beside the blob, it is `ErrorKind::Aborted`, since the
  writes are gone. A drop does the same as `close`, and a failure is lost.

## Transactions

`begin` borrows the connection exclusively and gives a `Transaction`, which stands for the connection until it ends:

```rust
/// Sells one book, or changes nothing.
fn sell(connection: &mut Connection, title: &str) -> Result<bool, Error> {
    let transaction = connection.begin_with(TransactionOptions { mode: TransactionMode::Immediate })?;
    transaction.execute("INSERT INTO sale (title) VALUES (?)", (title,))?;
    let sold = transaction.execute("UPDATE book SET stock = stock - 1 WHERE title = ? AND stock > 0", (title,))?;
    if sold == 0 {
        transaction.rollback()?;
        return Ok(false);
    }
    // Where this or a call before it fails, the transaction is dropped, which rolls it back.
    transaction.commit()?;
    Ok(true)
}
```

- **A dropped transaction rolls back and says nothing of a failure of that**, so end each one by `commit` or `rollback`.
  What a rollback left undone is undone as the database is opened the next time.
- **One that reads and then writes is better immediate.** `begin` alone takes its locks as it needs them, and its first
  write behind a read waits for nobody. It is `ErrorKind::Busy` at once while another connection writes, which may wait
  for this one to end. In WAL mode it is `ErrorKind::Stale` where another one committed since the read, and no other try
  helps then: roll it back and begin it anew.
- **`commit` can fail and leave the transaction open**, such as with `ErrorKind::Busy` while another connection reads a
  file with a rollback journal. Its `CommitError` has the transaction then, to try again; with `?` it is dropped:

  ```rust
  /// Commits, and tries it again as long as another connection reads.
  fn commit_with_patience(mut transaction: Transaction<'_>) -> Result<(), Error> {
      for _ in 0..10 {
          match transaction.commit() {
              Err(CommitError { error, transaction: Some(open), .. }) if error.kind() == ErrorKind::Busy => {
                  transaction = open;
              }
              ended => return Ok(ended?),
          }
      }
      transaction.rollback()
  }
  ```

- **`transaction.savepoint()` gives a `Transaction` within it**, which can be taken back alone, to any depth.
- **What cannot work does not compile**: a second `begin` within a transaction, a statement from before the transaction
  used in it, and a `commit` while rows of the transaction are still read.
- **A transaction can end early**: by a `COMMIT` or a `ROLLBACK` as SQL, by an `OR ROLLBACK`, by a full disk, by a value
  that is too long, and by a failure of the file system. Each further statement through the guard is an error then, also
  one behind that in the same script, since it would commit by itself.
- **What is full costs what it costs in SQLite**, also behind `max_page_count`, and so does a value that is too long. A
  statement that can write several rows and can fail by itself, such as an `UPDATE` of many rows by a function, is
  undone alone. Any other that writes takes the whole transaction with it, such as an `INSERT` of one row. A trigger and
  the action of a foreign key count with their statement. `is_autocommit` tells which it was.
- A rollback ends every `Rows` over what it undid, whose next row is `ErrorKind::Aborted`.

## Several databases

`ATTACH` opens a further file on the connection, up to `Limits::attached`, 10 by default and 125 at most. Its name and
that of the file are expressions, so both can be parameters:

```rust
/// Takes every book of the shop in the file at `path`, and gives how many these are.
fn take_over(connection: &Connection, path: &str) -> Result<u64, Error> {
    connection.execute("ATTACH ? AS other", (path,))?;
    let taken = connection.execute("INSERT INTO main.book SELECT * FROM other.book", ());
    connection.execute("DETACH other", ())?;
    taken
}
```

- **A transaction changes one of them**, whatever it reads, and beside it the temporary one. The statement that would
  change a second one, also one in memory, is `ErrorKind::SeveralDatabases` before it changes it, where SQLite commits
  them together. It is undone, and what the transaction did before stands and can be committed. What a savepoint takes
  back was no change, and neither is what finds nothing to change, such as a DELETE from an empty table, or a row that
  breaks a constraint before anything is written, such as a taken key. A change of a virtual table is one of the
  database it is in, whatever the table writes and when. An ANALYZE without a name changes every database, so it fails
  so while one is attached, and a REINDEX without a name does where two of them have an index with an entry.
- **A transaction locks each of them that it is to write**, as in SQLite: `BEGIN IMMEDIATE` and `BEGIN EXCLUSIVE` take
  the lock of every one but those that are only read. So a lock on a second file keeps other processes out, over many
  transactions with `PRAGMA other.locking_mode = EXCLUSIVE`. Where another connection holds one of the locks, the call
  is `ErrorKind::Busy` and gives back those it took.
- **The database that changed decides the commit.** Another connection may read one that the transaction locked and did
  not change: the COMMIT succeeds beside it unless a commit hook is set, where SQLite answers `database is locked`. If a
  savepoint took back a change of that one, a `Rows` of this connection over it can end as behind a rollback.
- **What the connection may, the file may**: the one of a connection that only reads is attached to be read. It comes
  through the file system of the connection, a new one gets the encoding of the main one, and one with another encoding
  is refused, as in SQLite. One that gets another encoding later, from another connection, is in the way of the
  statements that name it and of each PRAGMA that looks through the schemas, such as `table_info`, until it is detached.
  It is in the way of every statement where `Settings::checks_database` has yet to look through it. SQLite refuses every
  statement over a schema beside such a file. Without `Flag::AttachCreate` no file is created, and without
  `Flag::AttachWrite` none is written.
- **A name is a path**, also one that begins with `file:`, until `Settings::attaches_uris` is on.
- Where the program sets `cache_bytes`, `synchronous`, and what else holds for each database, it holds for one that is
  attached later too. The journal mode is that of the file.

### VACUUM

`VACUUM` writes a database anew without the pages that are free, and `VACUUM INTO 'copy.db'` writes that into a file
that is missing or empty. A `PRAGMA page_size` or a `PRAGMA auto_vacuum` before it counts for the new form, but the pages
of a database in WAL mode keep their size, as in SQLite. A failure at any point, and the end of the program, leave the
database as it was or as it shall be.

Meanwhile it takes about as much room again for a temporary file, which `Limits::temporary_bytes` does not count, and as
much for the journal or the log. SQLite attaches the new database, so it refuses a VACUUM where as many are attached as
may be. Here only `VACUUM INTO` is, since that names a file.

## Copies of a whole database

`Backup` copies a database of one connection into a database of another one while others go on to use the first, the
source. Each end has the name of its database: `main`, `temp`, or the one that ATTACH gave it.

```rust
/// Copies the database of the shop a few pages at a time, so that no sale waits for long.
fn back_up(shop: &Connection, copy: &mut Connection) -> Result<(), Error> {
    let mut backup = Backup::begin(shop, "main", copy, "main")?;
    while !backup.step(100)?.is_done() {
        thread::sleep(Duration::from_millis(20));
    }
    Ok(())
}
```

- **What arrives is the source as it is at the last step.** Between two steps nothing of it is locked. Where anybody
  changed it since the last step, the next one begins the copy anew, so a source that is written all the time needs one
  step for all pages, which is `run`. `progress` tells how far the last step came.
- **The destination is the old database until the last step**, which commits the new one as a whole. From the first step
  on nobody else writes it, and others read it in WAL mode alone. A drop of the backup, a failure, and the end of the
  program leave the old one. It keeps its journal mode and its limit of pages, and takes the size of the pages and the
  encoding from the source.
- **After an error a step can be tried again**, such as after `ErrorKind::Busy`, which a step also answers while the
  connection of the source has a transaction open that writes it.
- A destination within a transaction that SQL began is refused, and so is one in WAL mode whose pages have another size.
  Behind a DETACH of the source each step fails, where SQLite refuses the DETACH.

`serialize` gives the bytes that the file of a database would have, also of one in memory, and `Settings::image` opens
such bytes as a database in memory:

```rust
/// The shop as it is now in a database of its own, to try a change on.
fn rehearsal_of(shop: &Connection) -> Result<Connection, Error> {
    Connection::open_with(Settings::image(shop.serialize("main")?))
}
```

- The bytes have what the connection has not committed yet, and what stands in the write-ahead log alone. All of them
  are in memory at once, and no limit bounds them.
- An image comes from anywhere, so it is as hostile as a file, and a hardened connection looks through it: put it as the
  `DatabasePlace::Image` of `place` into `Settings::hardened()`. It can have up to 2 GiB. One in WAL mode has a rollback
  journal here, and the log that lay beside its file is no part of it.

These differ from SQLite:

- A change of the source by its own connection begins the copy anew, as one of another connection does. SQLite writes
  the changed pages into the destination.
- A destination with a rollback journal keeps it, also a new file. In SQLite it goes into WAL mode with a source in it.
- A destination in memory takes another size of the pages, and one that was read before another encoding.
- `max_page_count` of the destination holds for the copy too.
- An empty database gives no bytes. SQLite writes its first page for that.
- SQLite opens an image in WAL mode, and then no statement can read it.
- The bytes of an open transaction have the words of the rows that a table of `fts5` took in there. SQLite leaves them
  out, and the index of the image is damaged.

## Errors

`Error` has a `kind()` that a program acts on, the `code()` of SQLite, and a `message()`, which is that of SQLite
wherever SQLite has one. `offset()` is the byte of the text at which the fault stands, such as a name that nothing has,
and `None` for one that stands nowhere in it, such as a value that is there already. For a script `statement_begin()`
says beside it where the statement begins that failed, and both count in the whole text.

A kind can tell more than the code: `ErrorKind::CannotOpen` is a file that is missing or that the user may not open,
and `ErrorKind::LogNeedsWrite` one that is there, but whose log takes rights that the user has not, though the code can
be 14 for either. "Files that others use too" says what to do about that. `ErrorKind::ReadOnly` with the code 1544 or 14
is a file that the user may write, in a folder where the user may not create its journal.

**Which constraint was broken** says `broken_constraint()`, a `BrokenConstraint` with its `kind()`, its `table()`, its
`columns()`, and its `name()`, that of the index or of the CHECK. The message is no way to them: `t.a, b` names one
column or two there, and `age` a CHECK of that name or one that is `CHECK (age)`.

```rust
/// What a form says beside the field that its user has to correct.
fn advice(error: &Error) -> Option<String> {
    let broken = error.broken_constraint()?;
    match (broken.kind(), broken.columns()) {
        (ConstraintKind::Unique, [column]) => Some(format!("this {column} is taken")),
        (ConstraintKind::NotNull, [column]) => Some(format!("{column} is missing")),
        (ConstraintKind::Check, _) if broken.name() == Some("adult") => Some(String::from("only for adults")),
        _ => None,
    }
}
```

- The index that SQLite makes for a UNIQUE or a PRIMARY KEY has its name too, such as `sqlite_autoindex_t_1`. An
  `INTEGER PRIMARY KEY` has no index and so no name.
- A CHECK without a name gives its `condition()` as the schema has it, and none of its columns. An index over an
  expression gives its name alone, and so does SQLite.
- Where a statement of a trigger or of a virtual table broke it, it names the table that this one changed.
- A module can say it too, with a kind that is narrower than that of the error: a taken id of an `rtree` is a
  `ConstraintKind::PrimaryKey` here, and `ConstraintKind::Unspecified` with the plain code 19 in the error, as in
  SQLite. What a module names in its text alone gives `None`, such as the reversed bounds of an `rtree`, in
  `rtree constraint failed: r.(x0<=x1)`, and a taken rowid of a `geopoly`, for which SQLite names the column `_shape`.
- `None` is also a constraint of which SQLite names nothing: a foreign key, a `RAISE`, the no of a commit hook, a rowid
  of `fts5` that is taken, and one that `ALTER TABLE` is to add. The kind tells them apart. `ConstraintKind::Restrict`
  is a key that `ON DELETE RESTRICT` or `ON UPDATE RESTRICT` keeps, which has the code 1811 of a `RAISE` in SQLite, and
  `ConstraintKind::ForeignKey` one that points nowhere.

**The message of an error can hold what a row, an argument, or a path holds**, so mind where it goes. `Display` and
`Debug` of `Error` show its kind and its code alone, and a `BrokenConstraint` holds names and conditions of the schema
and no value. These messages can hold data:

- the text of a `RAISE`, which a trigger can compute from its row;
- what a function, a collation, a tokenizer, or a module of the program writes itself;
- a JSON path, as in `bad JSON path: '…'` and `not an array element: '…'`;
- what a MATCH of `fts5` looks for, as in `fts5: syntax error near "…"`, `no such column: …`,
  `expected integer, got "…"`, `unknown special query: …`, and `parse error in rank function: …`;
- a rowid, as in `no such rowid: …` and `fts5: missing row … from content table …`;
- a path, a URI, or a name that ATTACH, DETACH, or `VACUUM INTO` computes, as in `unable to open database: …`;
- the text of the statement, as in `near "…": syntax error`, where a program wrote a value into it in place of a `?`.

`Debug` of `Row`, `ParameterList`, and `Named` shows no value, and that of `DatabasePlace` no path and no byte. `Debug`
of `Statement` shows its text, which has no value of a parameter.

## Functions, collations, and modules of the program

The functions of the default build of SQLite are there from the start, with those of JSON, and so are `fts5`,
`fts5vocab`, and `rtree`; "What is not there yet" says what of them does not run. A program adds its own to a
connection:

```rust
/// Adds the function `initials(name)`, and the collation `TITLE`, which passes over the article of a title.
fn add_definitions(connection: &Connection) -> Result<(), Error> {
    let initials = FunctionDefinition::scalar("initials", ArgumentCount::Exactly(1), |call| {
        let Some(name) = c_text_argument(call, 0) else { return Ok(Value::Null.into()) };
        let name = String::from_utf8_lossy(&name);
        let initials: String = name.split_whitespace().filter_map(|word| word.chars().next()).collect();
        text_value(Cow::Owned(initials.into_bytes()), &call.context)
    })?;
    connection.add_function(initials)?;
    connection.add_collation("title", |left, right| {
        let [left, right] = [left, right].map(|title| title.strip_prefix(b"The ").unwrap_or(title));
        left.cmp(right)
    })
}
```

- **A function** is a `FunctionDefinition`: `scalar` for one of a row, `aggregate` for one over a group or a window, and
  `hosted` for one that runs SQL within its statement. The README of
  [`rattlebell__sqlite_functions`](../sqlite_functions/README.md) says how each is written. The same name with another
  number of arguments is another function, and one of the program goes before a built-in one.
- **What a schema may call.** An index and a generated column take a function only with `Stability::Constant`. And the
  schema of a file, its triggers, views, and constraints, calls one only where `Flag::TrustedSchema` is on or the
  function is `Trust::Innocuous`. `Trust::DirectOnly` keeps one that has an effect out of a schema in any case, so that
  no file runs it. `FunctionDefinition::with_properties` sets both.
- **A collation** has to be a total order, and always the same one, since an index stands in the order that it had as
  its rows were written. Behind a change of the order run `REINDEX title`.
- **A module** is any `Module`, whose tables `CREATE VIRTUAL TABLE` makes. The README of
  [`rattlebell__sqlite_vm`](../sqlite_vm/README.md) says what its parts are asked for. It declares the columns of a
  table itself, or by the text of a CREATE TABLE through `HostStatement::read_declaration`, and runs SQL by
  `HostStatement::prepare_sql`. `prepare` and `sorter` beside them take a program of the machine and records of a file.
  Those are for the packages below, so their types `Program`, `Sorter`, and `KeyOrder` are not exported here.
- **Every text is UTF-8**, whatever the encoding of the database is: that of an argument, of an answer, of a row of a
  virtual table, and of the SQL that a module runs.
- **`remove_function`, `remove_collation`, and `remove_module`** take one out again. What a schema still names is an
  error then, as the statement is prepared that needs it.
- **While a statement runs**, such as a `Rows` that is not at its end, no function and no collation is replaced or taken
  out, `ErrorKind::Busy`. A new one can come, and a module can change at any time.

These differ from SQLite:

- Behind `remove_function` a built-in function of the name answers again. In SQLite it stays hidden. `match` and the
  functions of FTS5 are none of these, and are gone then as in SQLite.
- `BINARY` cannot be replaced, `ErrorKind::Misuse`. For a LIKE over an index of `NOCASE` the planner goes by the order
  of SQLite, so a replaced `NOCASE` has to give the letters A to Z the same places.
- `PRAGMA collation_list` leaves out a collation that was taken out.
- A module that replaces another one gets the tables of that connected anew, but for those that take part in the
  transaction. In SQLite each table keeps the module that it was connected with, until the schema is read again.
- A statement over a virtual table with a column whose collation is not there fails each time. SQLite looks for the
  collation only as it connects the table.

### Who may do what

`set_authorizer` has a closure asked for each access of a statement as it is prepared, in the order in which SQLite
asks. An `Action` says what it is, and `Access` beside it in which database, and for which view or trigger:

```rust
/// Has each statement from now on read the books, and do nothing else.
fn allow_reading_books(connection: &Connection) -> Result<(), Error> {
    connection.set_authorizer(Some(Box::new(|access| match access.action {
        Action::Select => Authorization::Allow,
        Action::Read { table, .. } if table.as_bytes() == b"book" => Authorization::Allow,
        _ => Authorization::Deny,
    })))
}
```

`Authorization::Deny` refuses the statement, `ErrorKind::Unauthorized`. `Authorization::Ignore` lets it go on without
the access, with NULL for a column that it reads. `None` asks nobody any more. What was prepared before is asked for
again at its next run, and so is a statement whose schema changed.

VACUUM asks as it runs, since it attaches a database then: for an `Action::Attach` with the name of the file behind
`INTO`, or with an empty one. So does a statement that reads a PRAGMA as a table, such as `pragma_table_info`: for the
`Action::Read` as it is prepared, and for the `Action::Pragma` with each scan.

It is not asked about the ends of a `Transaction`, nor about what the connection reads for itself, such as a schema, the
size of a table for `PRAGMA optimize`, or a whole file for the check of `Settings::checks_database`. The README of
[`rattlebell__sqlite_schema`](../sqlite_schema/README.md) has the accesses that SQLite asks for otherwise. More
differences are of this package:

- `begin` and `savepoint` are an error too where the start of the transaction is ignored, since there is none then that
  a guard could hold: `ErrorKind::Unauthorized` with the code 23, `SQLITE_AUTH`, and the message
  `the authorizer left out the start of the transaction`. A `BEGIN` as SQL does nothing, as in SQLite.
- Of a VACUUM it hears the ATTACH alone, and SQLite asks for the statements too by which it copies the database. An
  ATTACH that is ignored refuses the VACUUM as one that is denied, where SQLite crashes.
- What a table of `fts5` or `rtree` runs over its own tables can be asked for with each statement. SQLite prepares it
  once for a connection, and reads a node of an R-tree without a statement.
- SQLite asks for `PRAGMA data_version` too, by which FTS5 sees that another connection wrote, and for the reads of
  `sqlite_stat1` behind an ANALYZE. Here nobody is asked for either.
- Under an authorizer no statement is taken from those that the connection keeps, so each one is compiled and heard for
  itself, also where several have the same text.

## Hearing of a statement, and ending it

A program sets a closure on the connection for each of these. Another one takes its place, and `None` ends it:

| Call                   | The closure                                                                    |
| ---------------------- | ------------------------------------------------------------------------------ |
| `set_update_hook`      | hears of each row that is inserted, updated, or deleted, as a `RowChange`      |
| `set_commit_hook`      | is asked before each commit of what was written; `true` rolls it back          |
| `set_rollback_hook`    | hears of each rollback of a whole transaction                                  |
| `set_progress_handler` | is asked each time that so many instructions ran; `true` ends the statement    |
| `set_busy_handler`     | is asked whether to wait for a lock again, not going by the timeout any more   |
| `set_trace`            | hears of the end of each run of a statement, as a `TraceEvent`                 |

```rust
/// Notes from now on what a statement ran for longer than `limit`, with what became of it.
fn note_slow_statements(connection: &Connection, limit: Duration, notes: Sender<String>) -> Result<(), Error> {
    connection.set_trace(Some(Box::new(move |event| {
        if event.duration > limit {
            // Nobody may read the notes any more.
            let _ = notes.send(format!("{:?} for {} rows: {}", event.duration, event.rows, event.sql));
        }
    })))
}
```

- **Each closure is `Send` and gets no connection.** It runs within the call of the statement, where a call of the
  connection is `ErrorKind::Misuse`. So have it note what it hears, and act on that behind the call.
- **The update hook hears of a change before that is sure to stay.** A failure or a rollback can still undo it, so keep
  what it says until the commit. It hears nothing of a table WITHOUT ROWID, of a row that `REPLACE` took out for another
  one, and of a DELETE without WHERE that empties a table at once, as in SQLite.
- **A commit that the hook refuses** is `ErrorKind::Constraint` of `ConstraintKind::CommitHook`, and its transaction is
  gone. The hook is asked once nothing but a fault of the file system is in the way any more, and for a VACUUM not at
  all.
- **In the order of SQLite** a statement asks the authorizer as it is prepared, tells its changes, asks for the commit,
  tells the rollback, and then its end.
- **A `TraceEvent` has the text of the statement**, its time, how many rows it gave, and the code of its failure. The
  values of the parameters are not in the text, but a value that the program wrote into the text itself is, so mind
  where it goes. The time is that within the calls of the connection, also waiting for a lock, by
  `Vfs::monotonic_nanoseconds`.

### Ending a statement from another thread

`interrupt_handle` gives an `InterruptHandle`, which any thread can keep, clone, and share. Its `interrupt()` returns at
once and ends every statement that runs on the connection, also one that waits for a lock:

```rust
/// Answers how many rows `sql` gives, or `None` where that takes longer than `limit`.
fn count_within(connection: &Connection, sql: &str, limit: Duration) -> Result<Option<usize>, Error> {
    let handle = connection.interrupt_handle();
    let (done, is_done) = channel::<()>();
    let watch = thread::spawn(move || {
        if is_done.recv_timeout(limit) == Err(RecvTimeoutError::Timeout) {
            handle.interrupt();
        }
    });
    let counted = connection.query(sql, ()).map(|rows| rows.len());
    drop(done);
    // Behind this no interrupt can meet the next statement.
    let _ = watch.join();
    match counted {
        Err(error) if error.kind() == ErrorKind::Interrupted => Ok(None),
        counted => counted.map(Some),
    }
}
```

- **What is ended is `ErrorKind::Interrupted`**, with the code 9. One that only read leaves the transaction open, and
  one that wrote rolls the whole of it back, also one that `begin` began. A yes of the progress handler does the same.
- **It ends within thousands of instructions**, or within a tenth of a second where it waits for a lock. A function, a
  module, a file system, and a busy handler of the program go on until they return, and a text is compiled to its end.
- **Nothing is ended where nothing runs**, and the next statement runs as ever. A `Rows` that stands on a row runs: its
  next step fails, and until it is ended or dropped so does each other statement. An open `Blob` runs too: it is still
  read and written, and `move_to` fails.
- **A commit, a rollback, and a checkpoint of the log that began go through**, since each ends by itself, also where a
  table of `fts5` or of a module still writes what it kept. But a `COMMIT` that waits for the lock of another connection
  is ended, and its transaction is rolled back.
- **A script stops**, also where the interrupt comes between two of its statements. SQLite would run the next one.

### Counting what was done

`Statement::counters` tells what the runs of a statement did, and `Statement::reprepare_count` how often its text was
compiled again:

```rust
/// Whether a query goes over whole tables or sorts, which an index may spare it.
fn may_need_index(connection: &Connection, sql: &str) -> Result<bool, Error> {
    let statement = connection.prepare(sql)?;
    statement.execute(())?;
    let counters = statement.counters();
    Ok(counters.full_scan_steps > 0 || counters.sorts > 0 || counters.automatic_index_steps > 0)
}
```

`Connection::cache_counters` tells how many pages the caches of all databases found, read, wrote, and hold, all of them
together. The numbers of a database go with its DETACH.

These differ from SQLite:

- A `PRAGMA`, an `ATTACH`, a `VACUUM`, and an `EXPLAIN` count their runs alone, and SQLite counts no run of an
  `EXPLAIN`. The number of instructions is that of this package. A change of the schema steps over other rows.
- `BEGIN`, `COMMIT`, `ROLLBACK`, and the statements of a savepoint are ended by no interrupt and by no progress handler.
- `None` in the place of a busy handler has the timeout hold again. In SQLite nothing waits then.
- The trace tells the statements of the program alone, not those that a table of `fts5` or `rtree` runs over its own.
  Of a statement in a script it has the text without the blanks and the comments before it.

## Settings

`Connection::open(path)` reads and writes a file, creates it where it is missing, and takes the defaults of everything.
`:memory:` is a database in memory, as `open_in_memory` gives it, and the empty path a temporary file. `open_with` takes
`Settings`, whose public fields a program sets:

- `place`, a `DatabasePlace`: a file with its `OpenMode`, memory, memory that begins as the bytes of a file, or a
  temporary file. `DatabasePlace::from_uri` reads it from a text, and `Settings::image` takes the bytes.
- `busy_timeout`, how long one call waits for the locks of others: in all, whatever it reads and writes, a whole script
  too. With `Rows` each row is a call. `set_busy_handler` puts a closure of the program in its place.
- `journal_mode`, which the open gives the file, also into WAL mode and out of it, or `None` for the one that it has.
- `synchronous`, `cache_bytes`, `cached_statements`, `new_database`, `locking_mode`, `secure_delete`,
  `auto_checkpoint_frames`, `max_page_count`, `temporary_storage`, `analysis_limit`, and `is_like_case_sensitive`.
- `attaches_uris`, whether the name of a file in a statement may be a URI.
- `limits`, how large a statement, its program, a schema, a value, and a result may be, how many instructions one
  statement runs, how many bytes the temporary files take, and how many databases are attached. One of SQLite counts at
  most as its default, but for the last.
- `checks_database`, whether each file is looked through before the first statement that uses it.
- `flags`, which `Flag` is on: one for each switch by which a PRAGMA or `sqlite3_db_config` changes what the connection
  does.
- `time_zone`, the local time of the date functions.

They hold values alone. The files, the clock, the random bytes, and the wait for a lock are those of Linux with
`open_with`, and those of another file system with `Connection::open_on(settings, vfs)`, whose `vfs` is a `SharedVfs`: an
`Arc` of a `Vfs` of the program, or of a `MemoryVfs`, by which
[connections share a database in memory](#a-database-in-memory-that-connections-share).

An open connection has `limits`, `set_limits`, `flag`, `set_flag`, and `harden`. A schema that new limits or switches do
not take is refused from the next statement on that needs it, as if the connection was opened with them, and setting them
back makes the connection usable again.

### PRAGMAs

Every PRAGMA of the default build of SQLite is there, with its columns, its rows, and its silence over a bad value.
Each changes the same setting as the field of `Settings` for it. These have an answer that is not that of SQLite:

- One acts and fails when it runs. `prepare` alone changes nothing.
- `mmap_size`, `threads`, `soft_heap_limit`, and `hard_heap_limit` are always 0: no file is mapped, no thread helps a
  sort, and there is no heap of the package's own.
- `temp_store_directory` takes no folder, which is `ErrorKind::Unsupported`.
- `read_uncommitted` and `cell_size_check` keep their value and change nothing: no two connections share a cache, and
  each page is looked at as it is read. `fullfsync`, `checkpoint_fullfsync`, and `empty_result_callbacks` do so too, as
  they do in SQLite on Linux.
- `journal_size_limit` holds for a rollback journal alone. A write-ahead log keeps its size until a checkpoint in the
  mode `truncate` or the end of the last connection.
- `default_cache_size` sizes the cache of this connection and writes the number into the file, but no later open goes by
  that. A file does not decide how much memory a program takes; `Settings::cache_bytes` does.
- `compile_options`, `function_list`, `module_list`, and `collation_list` tell what this package has.
- `optimize` looks at each table that ANALYZE has not seen whole, whatever the queries before were, and runs each ANALYZE
  as a statement of its own.
- `count_changes` gives the number that `changes()` has, also for an upsert that updates and for a view with INSTEAD OF
  triggers, where SQLite counts otherwise.
- `page_size` and `auto_vacuum` hold for the database that is named, also for its next VACUUM, where SQLite has one such
  setting for all.
- `page_size`, `journal_mode`, and `auto_vacuum` without a value read the database in a transaction, so they say what is
  true now, also where another connection made or changed the database meanwhile. They fail with `database is locked`
  beside an exclusive lock, and `page_size` keeps a shared lock behind a BEGIN. SQLite answers what it last knew and
  touches no file.
- `incremental_vacuum` gives no rows, where SQLite has one without a column for each page that goes back.
- `encoding` never changes that of a file that had a table once. SQLite takes another one there where every table was
  dropped and it has read that, and then no longer reads what it writes. Beside an attached file of that kind it changes
  nothing either, where SQLite takes the other one for the main database and cannot read the attached one any more.

A SELECT reads the rows of a PRAGMA as a table that is called as it, with `pragma_` before the name. Its argument stands
in brackets, also as a column of another table, and the name of the database behind it:

```rust
/// The table, the name, and the type of each column in the database.
fn describe_columns(connection: &Connection) -> Result<Vec<(String, String, String)>, Error> {
    let mut columns = Vec::new();
    let sql = "SELECT m.name AS owner, c.name, c.type FROM sqlite_schema AS m, pragma_table_info(m.name) AS c \
        WHERE m.type = 'table'";
    for row in connection.query(sql, ())? {
        columns.push((row.get("owner")?, row.get("name")?, row.get("type")?));
    }
    Ok(columns)
}
```

- **There is one for each PRAGMA that SQLite has as a table.** It leaves out `case_sensitive_like`,
  `incremental_vacuum`, `mmap_size`, `shrink_memory`, `temp_store_directory`, `wal_autocheckpoint`, and
  `wal_checkpoint`, so they are none here either.
- **It reads and never sets.** `pragma_foreign_keys` tells the switch and takes no argument. The argument of one that
  has it, and the database, are the hidden columns `arg` and `schema`, so `WHERE arg = 'book'` does the same as the
  brackets.
- **Its PRAGMA runs with each scan**, by the schema of then, and under the limits of the statement around. It fails with
  the message of the PRAGMA.
- **A view and a trigger of the schema** read one only where `Flag::TrustedSchema` is on.
- **`pragma_optimize` with a mask that asks for an ANALYZE**, as the one without an argument does, is
  `ErrorKind::Unsupported`, since a SELECT would write then. SQLite writes there. `PRAGMA optimize` runs the ANALYZE,
  and `pragma_optimize(-1)` tells what it would do.
- **Each one counts as a use of the database** for `Settings::checks_database`, also `pragma_quick_check`. So `PRAGMA
  quick_check` is what tells of the damage in a file that is refused.
- **A name that is not valid UTF-8**, which a file of another program can hold, is not found as an argument, since the
  text of the PRAGMA is UTF-8. SQLite finds it by its bytes.

These differ from the library of SQLite:

| What                                     | Here                              | SQLite                           |
| ---------------------------------------- | --------------------------------- | -------------------------------- |
| waiting for the lock of another program  | 5 seconds                         | not at all                       |
| the rows of `query`                      | 256 MB, by `Limits::result_bytes` | no bound                         |
| the rows of a schema                     | 256 MB, by `Limits::schema_bytes` | no bound                         |
| all temporary files together             | 16 GiB, then `ErrorKind::Full`    | no bound                         |
| a schema past a limit that is set later  | refused at once                   | refused once it is read again    |
| a parameter without a value              | an error                          | NULL                             |
| a second statement in a text             | an error, but for `run_script`    | the caller asks for it           |
| a NUL in a text                          | an error                          | the end of the text              |
| a PRAGMA                                 | acts when it runs                 | often when it is prepared        |
| `execute` of what changes no rows        | 0                                 | the count of the one before      |
| a rollback beside a statement that reads | ends it, also a `Blob`            | only with a change of the schema |
| `move_to` of a `Blob` in a new schema    | looks its names up again          | keeps the place of the column    |
| a length asked of a `Blob` that ended    | 0 behind a rollback at once       | 0 once `move_to` failed          |
| `close` of a `Blob` behind a rollback    | an error                          | only where a call met it before  |
| a transaction that changes two databases | an error                          | commits both                     |
| COMMIT beside a reader of a locked file  | succeeds where it is unchanged    | `database is locked`             |
| DELETE from an empty table               | leaves the file                   | counts in the `data_version`     |
| a URI behind ATTACH                      | a path, until a setting is on     | as the open of the main one says |
| `last_insert_rowid()` behind a VACUUM    | stays                             | counts views and triggers in     |

What SQL means has the defaults of the library, so foreign keys are not enforced until `Flag::ForeignKeys` is on.

### URIs

`DatabasePlace::from_uri` takes the text by which a user names a database: a path, `:memory:`, the empty text for a
temporary file, or a URI. It opens nothing, and what it gives goes into any settings:

```rust
/// Opens the database that a text names, such as `shop.db`, `:memory:`, or `file:shop.db?mode=ro`.
fn open_named(text: &str, is_trusted: bool) -> Result<Connection, Error> {
    let place = DatabasePlace::from_uri(text)?;
    let settings = if is_trusted { Settings::default() } else { Settings::hardened() };
    Connection::open_with(Settings { place, ..settings })
}
```

- **The form is that of [SQLite](https://sqlite.org/uri.html)**, with its messages. A parameter that this package cannot
  follow is refused, since a program would miss it in silence: `immutable=1`, `nolock=1`, `psow=0`, `modeof`, and `vfs`,
  in whose place `Connection::open_on` takes a file system. So is `mode=ro` without a file, as in
  `file::memory:?mode=ro`, since a `DatabasePlace` in memory cannot say it; ATTACH follows it.
- **`cache=shared` changes nothing**, since each connection has a cache of its own. So `file::memory:?cache=shared` is a
  database for one connection; "A database in memory that connections share" below has one for several.
- **`sqlite:data/shop.db` is a path**, as it is to SQLite, so it names a file `shop.db` in a folder `sqlite:data`. Programs
  that use such a form disagree over its slashes and its parameters, so one that takes it cuts its own prefix off and
  hands over the rest.
- All this holds for ATTACH and `VACUUM INTO` too, once `Settings::attaches_uris` is on, and the `mode` allows no more
  than the connection has.

## Files and SQL of strangers

A file is input like any other. `Settings::hardened()` is for one that nobody vouches for, and for SQL that a stranger
wrote; `connection.harden()` makes an open connection as strict:

```rust
fn open_untrusted(path: &str) -> Result<Connection, Error> {
    let place = DatabasePlace::File { path: path.to_string(), access: OpenMode::ReadOnly };
    Connection::open_with(Settings { place, ..Settings::hardened() })
}
```

It sets the defensive mode, in which SQL cannot write the schema or the shadow tables by hand, does not trust the
schema, takes no string in double quotes, and has the limits that SQLite advises for
[security](https://sqlite.org/security.html), as `Limits::high_security()` lists them. They are narrow, such as 10
parameters and expressions of a depth of 10, so set those that your own statements need. `Limits::attached` is 0, so no
statement names another file, neither by ATTACH nor by `VACUUM INTO`. Where you allow some, `Flag::AttachCreate`,
`Flag::AttachWrite`, and `Settings::attaches_uris` are still off: ATTACH then only reads files that are there, while
`VACUUM INTO` creates one all the same. Three things more bound what a file and a text can take:

- **A check before the first statement.** Each file is looked through as by `PRAGMA quick_check` before the first
  statement that uses it, and so are an image and what a backup copied into the connection. One with a fault is
  refused with `ErrorKind::Corrupt`, and `PRAGMA integrity_check` still says where the fault is. It reads the whole
  file once, which took 11 seconds of a processor for 317 MB. `checks_database` turns it off.
- **500,000,000 instructions for each statement**, `Limits::run_instructions`, then `ErrorKind::Interrupted`. Over a
  file of 317 MB with 2.7 million rows, the check took 36 million, `PRAGMA integrity_check` 71 million, and a join of
  all rows with a GROUP BY 44 million. The most that was found is 160 million, for `PRAGMA integrity_check` over 400 MB
  of the smallest rows. A text that means to take long, such as a join of a large table with itself, ran 6 to 9 million
  in a second, so it ends after about a minute. A file of more than about 4 GB needs a higher bound for the check. A
  commit, a rollback, and a checkpoint of the log copy their pages whatever the bound is. Only what a table of `fts5` or
  of a module still writes at the commit counts for it.
- **1,000,000,000 bytes of temporary files**, `Limits::temporary_bytes`, then `ErrorKind::Full`. A sort of all rows of
  that file took 273 MB, and an index over its longest column 328 MB. A sort of large blobs writes 1 GB in a second.

So a file or a text can still keep a thread busy for about a minute with each statement. Where that is too long, set
fewer instructions, or have another thread end the statement by an `InterruptHandle`.

- **What a file cannot do:** end the program, reach memory that is not its own, run code of the machine, or open another
  file. Damage is an error, such as `ErrorKind::Corrupt`, or a wrong row where only that row is damaged. The tests hold
  this with files that are cut at every length, with bytes turned, with pages exchanged, and with schemas that lie.
- **What a file can do, also with `hardened`:** give a text in an INTEGER column, which SQL allows but in a STRICT table,
  so the types of `get` are the check that counts. Its triggers and views run with the statements of the program. And its
  indexes can lie: `quick_check` finds a NULL in a NOT NULL column and a row that a CHECK forbids, and the file is
  refused, but it does not hold the entries of an index against the rows, so a query can miss a row, and a UNIQUE column
  can have a value twice. `PRAGMA integrity_check` finds these two. Without the check, a file can give any such row.
- **What a text can do:** all that the connection may, so open the file read only where the text shall not write. With
  the default settings that is every file that the program may open: ATTACH reads and writes it, and `VACUUM INTO`
  creates it, also on a connection that only reads. With `hardened`, or with `Limits::attached` at 0, it opens no other
  file, and `load_extension` is never there. A plain VACUUM runs all the same, which takes room for a second file as
  large as the database, beside the bound of the temporary files. It cannot shut the connection out of its own database
  either: a CREATE or an ALTER TABLE reads the schema that it makes, and where that cannot be read or is past a limit,
  the statement fails and nothing of it stays.
  With a PRAGMA it changes how the connection works, such as `busy_timeout`, `cache_size`, `synchronous`, `locking_mode`,
  and `journal_mode`, but none of the limits, not the defensive mode, and not the check of the file. An authorizer
  bounds a text further; "Who may do what" above shows how.

## Threads and async

| Type                                                    | To another thread | Shared by threads |
| ------------------------------------------------------- | ----------------- | ----------------- |
| `Connection`                                            | yes               | no                |
| `Statement`, `Rows`, `Transaction`, `Backup`, `Blob`    | no                | no                |
| `InterruptHandle`                                       | yes               | yes               |
| `Row`, `Value`, `Column`, `Error`, `Settings`, `Limits` | yes               | yes               |

A connection is `Send`, also in the middle of a transaction that SQL began, and not `Sync`: every call, also one that
reads, changes the cache and the transaction, and a lock around each call would still let two threads mix their
statements in one transaction. So give each thread a connection of its own, or put one behind a `Mutex` and hold that
for a whole transaction.

A call blocks its thread while it reads, writes, and waits for a lock. So an async program gives the connection a thread
of its own, which takes jobs over a channel:

```rust
type Job = Box<dyn FnOnce(&mut Connection) + Send>;

/// A connection on a thread of its own, which ends once each clone of this is gone and each job is done.
#[derive(Clone)]
struct Database {
    jobs: Sender<Job>,
}

impl Database {
    fn open(settings: Settings) -> Result<Database, Error> {
        let mut connection = Connection::open_with(settings)?;
        let (jobs, queue) = channel::<Job>();
        let started = spawn_with_deep_stack(thread::Builder::new().name(String::from("database")), move || {
            for job in queue {
                job(&mut connection);
            }
        });
        started.expect("the system starts a thread");
        Ok(Database { jobs })
    }

    /// Runs `work` on the thread and hands what it answers to `answer`, such as the sender of a oneshot channel.
    fn call<Answer>(
        &self,
        work: impl FnOnce(&mut Connection) -> Answer + Send + 'static,
        answer: impl FnOnce(Answer) + Send + 'static,
    ) {
        // The thread takes jobs as long as this lives.
        let _ = self.jobs.send(Box::new(move |connection| answer(work(connection))));
    }
}
```

`channel` and `Sender` are those of `std::sync::mpsc`, and `spawn_with_deep_stack` spares the connection a thread for
each text that it compiles, as "The stack" below says. A task sends its job, with the sender of a oneshot channel of its
runtime as `answer`, and awaits the receiver. **A job is whole**: it begins its transaction and ends it, so no other
task runs a statement in between, and one whose task is dropped still runs to its end.

- **A call from within another one** of the same connection is `ErrorKind::Misuse`, such as one from a function, an
  authorizer, a hook, or a file system of the program that finds the connection in a thread-local. Some of these run on
  another thread than the call, where a thread-local of the program is another one. Only `interrupt_handle` and its
  `interrupt` work there.
- **The stack.** A text and a schema are read, compiled, and dropped on a thread with a stack of its own, so the deepest
  ones that the limits take need none of the caller's. A statement runs on the stack of its caller, so **leave a call
  512 kB**; a thread that `std` starts has 2 MB. Most calls need less than 64 kB, however deep a value nests. More goes
  where statements run within each other: a table of `fts5` whose content is another virtual table, or a function that
  runs SQL. A file alone can nest them, and each takes up to 16 kB. So at most 16 run within one, and the next one is
  `ErrorKind::Failed` with `statements nested too deep`. The most that was measured is 302 kB, and what the functions and
  modules of the program take themselves comes on top. SQLite has no such bound: a file with 1000 of these tables ended
  it by an overflow of a stack of 512 kB.
- **A thread that `spawn_with_deep_stack` starts needs no other one.** It takes a `std::thread::Builder`, sets the size of
  the stack to 16 MB, of which only what is used takes memory, and gives what `Builder::spawn` gives. Each call measures
  what is left there and works in place where the deepest text fits. The program may have 6 MB of its own frames above a
  call, with what the closure of the thread holds by value. With more, a compile starts a thread as elsewhere, so a wrong
  guess costs time and never safety. So it does on the whole thread where the answer of the closure takes more than
  16 kB: answer a large value in a `Box`. The main thread and those of `std::thread::spawn` say nothing of their size, so
  nothing changes there.
- **Memory.** A connection keeps its pages up to `Settings::cache_bytes`, and what it compiled up to 16 MB or
  `Settings::cached_statements`. With that it keeps the values of parameters that decided the way to the rows.

## Files that others use too

A program with the C library, another process, or another connection can use a file at the same time, with the locks of
SQLite. An attached file is locked like the main one, until its DETACH.

**For a pool of connections put the database into WAL mode**, by `PRAGMA journal_mode = WAL` or by
`Settings::journal_mode`. The file remembers it, and any number of connections, processes, and programs with the C
library share it then:

- **Readers go on while one writes**, each on the snapshot of its first read, and wait for no commit. One writes at a
  time, and the next one waits for it by `busy_timeout`. One that reads before it writes can come too late, as
  [Transactions](#transactions) says, so begin it with `TransactionMode::Immediate`.
- **A transaction or a `Rows` that stays open lets the log grow**, since no checkpoint copies what was committed behind
  its snapshot. The last connection copies the log into the database and deletes it, with the file `-shm` beside it.
- **The way out of WAL mode needs that no other connection is open that has used the database**, also an idle one of the
  pool. It is `ErrorKind::Busy` at once otherwise, and the mode stays. `PRAGMA locking_mode = EXCLUSIVE` needs the same
  for the next write, and keeps all others out then.
- **A connection that only reads can take part.** Where the user may not write the files `-wal` and `-shm`, both have to
  be there already, and it is `ErrorKind::LogNeedsWrite` otherwise, with the code 14, 1544, or 1288, as SQLite has it.
  Then open the file with the right to write its folder, or have the last connection that writes leave WAL mode by
  `PRAGMA journal_mode = DELETE`, or stay open, which keeps both files there. A connection that only reads copies
  nothing and deletes nothing, so the log stays behind it.
- **All of them have to run on one machine**, since they share the index of the log in `-shm`. A file system of the
  network does not do.
- **One process must not open a database both by this package and by the C library**, such as through another dependency:
  the C library can lose its locks there, which damages the database without an error.
  [`rattlebell__sqlite_vfs`](../sqlite_vfs/README.md) says why.

### A database in memory that connections share

`:memory:` is a database for its connection alone. Several share one as a file in a `MemoryVfs`, a file system in memory
of which each has a clone. `MemoryVfs::with_clock_of` gives it the clock, the random bytes, and the wait of another file
system:

```rust
/// Opens the shop in `files`, for each thread that has a clone of them.
fn open_shared(files: &MemoryVfs) -> Result<Connection, Error> {
    let place = DatabasePlace::from_uri("shop.db")?;
    Connection::open_on(Settings { place, ..Settings::default() }, Arc::new(files.clone()))
}

/// Takes books into a shop in memory while another thread sells one, and answers how many are there then.
fn deliver_beside_a_sale() -> Result<i64, Error> {
    let files = MemoryVfs::with_clock_of(Arc::new(LinuxVfs));
    let mut shop = open_shared(&files)?;
    shop.run_script("CREATE TABLE book(title TEXT, stock INTEGER); INSERT INTO book VALUES('Emma', 0)")?;
    let delivery = shop.begin_with(TransactionOptions { mode: TransactionMode::Immediate })?;
    let seller = files.clone();
    // The delivery has the lock for writing by now, so the sale waits until that is committed.
    let sale = thread::spawn(move || open_shared(&seller)?.execute("UPDATE book SET stock = stock - 1", ()));
    delivery.execute("UPDATE book SET stock = stock + 5", ())?;
    delivery.commit()?;
    sale.join().expect("the sale ends without a panic")?;
    let book = shop.query_first("SELECT stock FROM book", ())?;
    book.expect("the shop has one book").get("stock")
}
```

- **It works as a file does**, with the locks, `busy_timeout`, and WAL mode, in which readers go on while one writes.
- **It lives as long as somebody has the files**: until the last clone of them and the last connection over them are gone.
  A connection that closes leaves the database there for the next one. Each `with_clock_of` begins without any file, so
  two of them share nothing, whatever their paths are.
- **Every file of these connections is in the same memory**, so no SQL reaches the disk: one that ATTACH or `VACUUM INTO`
  names, a journal, a log, and what a statement puts aside. So `Limits::temporary_bytes`, 16 GiB by default, counts bytes
  of memory here. A file has at most 2 GiB; more is `ErrorKind::Full`.
- **`MemoryVfs::new` is for tests.** Its random numbers are the same each time, its clock stands still, and a wait for a
  lock is over at once.

## For the author of a driver or a pool

A connection that is kept open spares each request the open, the read of the schema, and the compile of its texts.
`Connection::reset` makes it as new in between, so that no request finds what the one before it left:

```rust
/// Connections to one database, each lent to one request at a time.
struct Pool {
    settings: Settings,
    idle: Mutex<Vec<Connection>>,
}

impl Pool {
    /// Does the work of a request on a connection that is as new.
    fn lend<Answer>(&self, work: impl FnOnce(&Connection) -> Result<Answer, Error>) -> Result<Answer, Error> {
        let idle = self.idle.lock().expect("nobody panics with the lock").pop();
        let mut connection = match idle {
            Some(connection) => connection,
            None => Connection::open_with(self.settings.clone())?,
        };
        let answer = work(&connection);
        // One that is not as new is dropped here, and a later request opens another one.
        if connection.reset().is_ok() {
            self.idle.lock().expect("nobody panics with the lock").push(connection);
        }
        answer
    }
}

/// Runs a text that a request sent, and answers its rows and whether it can have changed a database.
fn run_text(connection: &Connection, sql: &str) -> Result<(Vec<Row>, bool), Error> {
    let rows = connection.stream(sql, ())?;
    let is_change = !rows.is_read_only();
    Ok((rows.collect::<Result<_, _>>()?, is_change))
}
```

- **What `reset` ends.** It rolls back an open transaction, detaches every database, drops the temporary tables, and sets
  `last_insert_rowid`, `changes`, and `total_changes` to 0. What a PRAGMA set goes back to what the program said, by
  `Settings` and by `set_flag`, `set_limits`, `harden`, and `set_busy_handler` since. That gives up a lock that
  `PRAGMA locking_mode` kept, but not the shared one that a connection to a database in WAL mode has while it is open.
- **What it keeps.** The functions, collations, modules, hooks, and the authorizer of the program stay, so add them once
  behind the open, and so do the page cache, the schemas, and the compiled statements. What stands in the file is no
  matter of the connection: its rows, `user_version`, `application_id`, and whether it is in WAL mode.
- **What it costs.** Behind a request that left nothing it reads nothing of the file, and no text is compiled again. What
  the texts go by costs a compile of each as a request changes it, and once more behind the reset: an ATTACH, a temporary
  table, and a PRAGMA that sets a flag, such as `foreign_keys`, or `case_sensitive_like`, `analysis_limit`, or the
  `encoding` before the first table. Other PRAGMAs, such as `cache_size` and `busy_timeout`, cost none. So say in
  `Settings` what every request needs. Statistics of ANALYZE that were read within a transaction are read once more too,
  since a rollback can have undone them, and behind a change of `sqlite_schema` by hand the schema is. A lock that
  `locking_mode` kept goes by the call that unlocks alone: the reset reads nothing for it and waits for nobody.
- **Drop a connection whose `reset` fails.** Only a part was done then. It is `ErrorKind::Misuse` where `Rows` or a
  `Blob` went to `mem::forget`, and that of the file system where a rollback failed, which the next open finishes, or
  where a lock could not be given up. Where the file system refused to give one up behind a statement before, nobody is
  told, as in SQLite, and that lock can stay until the connection is closed.
- **End a request that takes too long** by its `InterruptHandle`, as "Ending a statement from another thread" above
  shows. An `interrupt` ends what runs at that moment and nothing later, but it does not know whose statement that is. So
  end or join whoever may call it before the connection is lent again.
- **`Rows::is_read_only`** tells of the statement that runs what `Statement::is_read_only` tells of a prepared one, so
  `stream` does alone. As in SQLite a `BEGIN` only reads and a `BEGIN IMMEDIATE` does not.
- **Decide by `Error::kind`** what to do with a failure: try a `Busy` again, begin the transaction of a `Stale` anew, and
  split that of a `SeveralDatabases`. `Error::broken_constraint` says which table, columns, and index or CHECK a
  `Constraint` is about, so no driver has to read the message, which can hold data of a row, as [Errors](#errors) says.
  `Error::code` is the extended result code of SQLite, for a driver whose errors have one.
- **Start the thread of a connection by `spawn_with_deep_stack`**, as "Threads and async" above does, so that a text that
  is new costs no thread.

## How it is held against SQLite

`scripts/check-against-sqlite.sh` sends the same statements to a `Connection` and to the `sqlite3` of the release the
port follows, and compares the rows, the messages, the codes, and the counters behind each one. Both also work in turns
on one file, over every page size, encoding, and auto-vacuum mode, with a rollback journal and with a log that the other
left, and `sqlite3` finds each file whole, also those that a statement attaches or copies into. A backup and an image
are held against `.backup`, `.restore`, and `.open --deserialize`. Either one is killed
within a transaction and within a VACUUM, and both then read the same rows; and each refuses the other by the locks of
SQLite. What this version refuses as `Unsupported` is left out.

### The public tests of SQLite

`scripts/run-public-tests.sh` runs the tests that SQLite publishes through a `Connection`: the records of
[sqllogictest](https://sqlite.org/sqllogictest/), and the blocks of the `test/*.test` files of the source of SQLite that
need nothing but SQL. Each run of CI takes 49 of the 622 files of sqllogictest, with one of each kind that is generated,
and all 1,211 files of SQLite; `--long` takes the rest too. The `sqlite3` of the same release passes every record that is
not left out. The counts here are those of a run at version 0.1.0:

|             | sqllogictest | the files of SQLite |
| ----------- | ------------ | ------------------- |
| passed      | 323,361      | 17,510              |
| unsupported | 0            | 2,245               |
| left out    | 0            | 29,017              |

- **Failed:** three records. The lists in `scripts/public-tests/known-failures/` name each one with the package it belongs
  to, and a run fails on any other.
- **Passed:** `scripts/public-tests/passed.txt` has the number of each file, and a run fails where a file passes fewer or
  has none there.
- **Left out**, since nothing of Tcl runs here: 17,017 tests need a run of Tcl, 7,952 stand behind one of those that may
  have changed the database, and 1,866 behind a change that is unsupported. The other 2,182 compare a plan, use a second
  connection or file, need what only the test program of SQLite has, or have an answer that depends on the hour of the
  day. A loop counts as the tests that are written in it.

## How fast it is

Slower than the C library, by how much depends on the work. A ratio of 4 means that this package takes four times as
long:

Measured on 2026-12-26 on Intel(R) Xeon(R) Processor @ 2.10GHz, 4 cores:
version 0.1.0 of this package, built by Rattle 3237c1496bb7 with `-O3`,
against SQLite 3.54.1 in Node 24.24.0.

| What                                                      | This package | SQLite | Ratio |    Spread |
| --------------------------------------------------------- | -----------: | -----: | ----: | --------: |
| Open the file, run one query, close: 200 times            |        67 ms | 7.8 ms |   8.6 |  2 %, 4 % |
| INSERT 100,000 rows in one transaction                    |       406 ms |  90 ms |   4.5 |  2 %, 9 % |
| INSERT 1,000 rows, each in its own transaction            |       388 ms | 372 ms |   1.0 | 9 %, 13 % |
| Find a row by its rowid, 100,000 times                    |       695 ms | 390 ms |   1.8 |  1 %, 2 % |
| Find a row by an index, 100,000 times                     |       846 ms | 378 ms |   2.2 |  1 %, 2 % |
| Filter 100,000 rows without an index                      |        49 ms | 5.1 ms |   9.8 |  1 %, 6 % |
| Sort 100,000 rows and read them all                       |       191 ms |  54 ms |   3.5 |  2 %, 3 % |
| Join 100,000 rows with another table by its index         |       325 ms |  64 ms |   5.0 |  1 %, 2 % |
| Filter 100,000 rows by a query within an expression       |       332 ms |  87 ms |   3.8 |  1 %, 3 % |
| UPDATE a row by an index, 10,000 times in one transaction |        76 ms |  19 ms |   3.9 | 2 %, 14 % |
| DELETE a row by an index, 10,000 times in one transaction |        95 ms |  27 ms |   3.5 |  1 %, 1 % |
| LIKE over 100,000 texts                                   |        57 ms | 8.3 ms |   6.9 |  5 %, 1 % |
| `json_extract` over 100,000 texts                         |       109 ms |  29 ms |   3.7 |  5 %, 6 % |
| Run the same text 20,000 times, without `prepare`         |       148 ms | 159 ms |   0.9 |  1 %, 9 % |
| Run 2,000 different texts                                 |       145 ms |  19 ms |   7.4 |  5 %, 4 % |

- **The times are medians** of 5 to 15 runs in turns, each on a file of its own with the default settings of either
  side. The spread is the width of the middle half of them, as a part of the median, first for this package and then for
  SQLite.
- **The C library is the one within Node**, called by `node:sqlite`, so its version is not the one that the port
  follows, and its times hold the calls of Node: about 0.5 microseconds for each run of a statement, and more for its
  values and rows. Where a statement does little, the ratio to a program in C is higher.
- **A text that is new and a schema that is read cost a thread**, which has the deep stack for them, so opening a file
  and running texts that differ are far behind, and further on a machine whose processors are all busy. Write values as
  parameters, and keep a connection open. A thread of `spawn_with_deep_stack` needs no other one for them.
- **The same text again costs no compile here**, since the connection keeps it. `node:sqlite` compiles it each time.
- **`bell build` makes a build for development**, which took about twice as long in most of these cases. The numbers are
  of a build at `-O3`, which `cargo-rattle build --release` of the compiler makes and bell has no option for.
- A window is common too, but is not there yet. A query behind FROM, a compound such as UNION, and a recursive query
  are, but nothing of them is measured.

`scripts/benchmark.sh` measures all this again on x86-64 Linux, in about three minutes with the build, and
`scripts/benchmark.sh join` one case by its name in `scripts/benchmark/cases.mjs`.

## What is not there yet

What the planner refuses is `ErrorKind::Unsupported`, whose message names it. The README of
[`rattlebell__sqlite_planner`](../sqlite_planner/README.md) has the list. A query within an expression of any statement
but a SELECT is on it, so the file behind ATTACH and `VACUUM INTO` cannot come from one.

A PRAGMA that SQLite does not know does nothing, as there.

A transaction that changes two databases is `ErrorKind::SeveralDatabases`, since a commit that is whole in both after a
crash needs the super-journal of SQLite, which this version does not write. "Several databases" above says what works.

Many CREATE statements in a row take long in a database that has thousands of tables, since each of them reads the whole
schema.

## What will not come

These calls of the C library have no sense here:

| What                                                            | Why                                                     |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| `sqlite3_malloc`, the memory hooks, destructors, pointer values | Rattle owns its memory, and a value drops by itself     |
| `sqlite3_config`, mutexes, the threading modes                  | nothing is global, and the types say what threads share |
| the UTF-16 variants of a call                                   | a text of Rattle is UTF-8                               |
| `load_extension`, `enable_load_extension`                       | it loads code of C, and is a way in for a hostile text  |
| `sqlite3_file_control`, `sqlite3_vfs_register`                  | `Connection::open_on` takes the file system itself      |
| `sqlite3_get_table`, the callback of `sqlite3_exec`             | `query` and `stream` give typed rows                    |
| the shared cache, `sqlite3_unlock_notify`                       | SQLite itself advises against it                        |
| the scan status, sessions, snapshots                            | they are no part of the default build of SQLite         |

## API

- `Connection`, `Statement`, `Rows`, `Transaction`, `TransactionOptions`, and `CommitError` are what a program works
  with. Beside the calls above, a connection has `changes`, `total_changes`, `last_insert_rowid`, `is_autocommit`,
  `is_read_only(database)`, and `reset`. All of them answer a `Result`, since each can be called from within another.
  `Rows` has `columns` and `is_read_only`.
- `Connection` takes what a program adds by `add_function`, `add_collation`, `add_module`, a `remove_…` for each, and
  `set_authorizer`. `FunctionDefinition`, `Module`, `Access`, and what they name come from the packages below.
- `Connection` tells a program of its statements by `set_update_hook`, `set_commit_hook`, `set_rollback_hook`,
  `set_progress_handler`, `set_busy_handler`, and `set_trace`, with `RowChange`, `RowChangeKind`, and `TraceEvent`.
  `interrupt_handle` gives the `InterruptHandle`, and answers no `Result`.
- `StatementCounters` and `CacheCounters` say what was done, by `Statement::counters` and `Connection::cache_counters`.
- `Backup` copies a whole database in steps, whose `CopyProgress` has the `pages_left` and the `page_count` of the
  source, and `Connection::serialize(database)` gives its bytes.
- `Connection::open_blob` gives the `Blob` of a `BlobPlace` with a `BlobAccess`, which has `length`, `read_at`,
  `write_at`, `move_to`, and `close`.
- `Row`, `Column`, `FromValue`, `Parameters`, and `Named` carry the values.
- `spawn_with_deep_stack` starts a thread on which a connection compiles in place.
- `Settings`, `DatabasePlace`, `JournalMode`, `Flags`, `Flag`, and `Limits` say how a database is opened.
- `Error`, `ErrorKind`, `ColumnFault`, and `BrokenConstraint` say what went wrong.

The types of the packages below that these name are here too, such as `Value`, `ConstraintKind`, and `Vfs`. The `Row` of
`rattlebell__sqlite_vm`, which a statement of a module or of a function gives, is `StatementRow` here.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these: `Row`, `ParameterList`, and `Named` hold
values, which can be a real; `Settings` holds a time zone; and `Connection`, `Statement`, `Rows`,
`Transaction`, `Backup`, `Blob`, `CommitError`, and `InterruptHandle` stand for an open database.

### Types that can grow

A later version can add to a type that is `#[non_exhaustive]`, and the program still compiles. A `match` over such an
enum needs an arm `_`, and a pattern of such a struct ends with `..`. A case that is there keeps its fields: what has
more to say comes as a new case.

- **What went wrong, and what a program names**: `ErrorKind`, `ConstraintKind`, `VmError`, `ColumnFault`, `FormatError`,
  `VfsErrorKind`, `VfsOperation`, `DefinitionError`, `DeclarationError`, `Flag`, `DatabasePlace`, and `ParameterList`.
- **What a module or an authorizer is asked about**: `Action`, `ConstraintSubject`, `ConstraintOperator`, and
  `RowsWanted`. An authorizer had best deny an `Action` that it does not know, and a module leaves a constraint that
  it does not know to the statement.
- **What a program is given**: `Column`, `RowChange`, `TraceEvent`, `CommitError`, `Access`, `CacheCounters`,
  `CopyProgress`, `StatementCounters`, `Counters`, `IndexQuestion`, `IndexConstraint`, `ColumnConstraint`, `OrderTerm`,
  `FunctionContext`, `FunctionCall`, `ConstructorCall`, and `FilterCall`. Its fields can be read. Those that a test of a
  function or of a module needs have a `new`, and the counters a `Default`.
- **The errors that a program makes too**: a file system makes a `VfsError` by `VfsError::with_errno` or
  `VfsError::without_errno`, and a function a `CallError` by `CallError::failed` or `CallError::new`.

The others stay open, and one more case or field in them is a breaking change:

- **What a program fills in** is written as a struct, whole or with `..Default::default()`, which the attribute would
  forbid: `Settings`, `Limits`, `TransactionOptions`, `BlobPlace`, `NewDatabase`, `LikeShape`, `FunctionProperties`,
  `SubtypedValue`, `IndexPlan`, `PlannedArgument`, `ColumnDeclaration`, `KeyTerm`, `TableOverload`, and `TextSettings`.
- **The format of the file** closes `Value`, `ValueRef`, `TextEncoding`, `AutoVacuum`, `SortDirection`, and
  `ObjectKind`.
- **The interface of SQLite** closes these, and a program chooses among their cases or answers each of them:
  `JournalMode`, `LockingMode`, `Synchronous`, `SecureDelete`, `TemporaryStorage`, `TransactionMode`,
  `TransactionOperation`, `SavepointOperation`, `Authorization`, `ConflictResolution`, `Trust`, `Comparison`,
  `Affinity`, `RowChangeKind`, `TableChange`, `Step`, and `BlobAccess`.
- **What a function or a module says of itself, and what a file system is asked for**, needs an answer for each case,
  and the build shall ask for a new one: `ArgumentCount`, `Stability`, `SchemaPlace`, `InlineFunction`,
  `AggregateShortcut`, `FixedFrame`, `FrameRow`, `OffsetRow`, `Implementation`, `AccumulatorFunction`, `Creation`,
  `KeyDeclaration`, `ColumnUse`, `RowUse`, `Collation`, `OpenMode`, `SyncMode`, and `LockKind`.

A type without a public field or case, such as `BrokenConstraint`, can grow by itself.

## License

Apache License 2.0, see [LICENSE](LICENSE).
