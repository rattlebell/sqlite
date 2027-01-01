# Changelog

What changed for a user of `rattlebell__sqlite_vm` in each release, the newest first.

## 0.4.0

### Breaking changes

- build on `rattlebell__sqlite_btree` 0.3.0, `rattlebell__sqlite_format` 0.3.0, and `rattlebell__sqlite_pager` 0.3.0
  (#137, #143, #162)
  - `Machine::new` takes a `Btree` of this version, and a `Value` is that of this `rattlebell__sqlite_format`. A program
    that names one of the three packages itself raises it along, and changes nothing else for this package.

### Features

- prove the conversions, comparisons, and operators of values (#176)
- prove how texts and numbers turn into each other (#173)
- prove that a call stays within its routine (#138)
- prove that a built program names only what it has (#135)
- prove when routines call each other in a ring (#132)
- prove what a failure and a commit do to the transaction (#127)
- prove what savepoints, schemas, and temporary files answer (#125)
- let a virtual table say which shadow tables it keeps (#119)
  - `Table::keeps_shadow` says whether a table keeps something under a suffix that `Module::is_shadow_name` takes, so
    that `ALTER TABLE` gives that one its new name too. It is true by default, so a module that is there already needs
    no change. `VirtualTable::keeps_shadow` asks the connected table.
  - `refuse_own_name` is for a module of SQLite. It refuses the rename of a table whose first shadow table would get the
    name that the table had, as SQLite does.

### Performance

- read a record only up to the column that is asked for (#111)
  - `Instruction::Column` read every overflow page of a row for its first column too. Now a column in front of a large
    value costs none of the pages of that, and one without bytes, such as NULL, none wherever it stands.

### Fixes

- keep a transaction from a commit while a foreign key is violated (#127)
  - A statement that was undone could commit the transaction although another one had left a violation that waits for the
    commit. And a rollback could forget the violation that a running statement had counted, which then ended well.
- take the subtype of a value away by a CAST as SQLite does (#138)
  - `json_array(CAST(CAST(json('[1]') AS BLOB) AS TEXT))` gives `["[1]"]`, where it gave `[[1]]`.
- refuse a routine that is written for another number of arguments (#135)
  - It is `BuildFault::ForeignRoutine`, where the program took the routine and dropped the arguments. EXPLAIN shows the
    name also of a routine that was written before it was named.
- judge a damaged record as SQLite does, column by column (#111)
  - The last column of a record that does not end with it is an error of the code `SQLITE_CORRUPT`, where it gave a
    value. A column of a type that the format reserves is NULL and one behind it gives its value, where both were an
    error. A record whose header states a length of 0 has no column, where each was an error, and one whose header holds
    no type is an error for each.
- keep the cursor of a program where it stands beside an open value (#111)
  - `Machine::read_blob` and `Machine::write_blob` go by a cursor of their own. They moved that of `LocateValue`, so a
    program that had stepped on and went on behind its row read the columns of another row.

## 0.3.0

### Breaking changes

- give the message of SQLite for every failure (#24)
  - `CallError::text` gives an `Option`: `None` for an error that `?` turns into a `CallError`, where it was what the
    error prints. The new `CallError::message` gives what to show: the text, or without one, that of SQLite.
- find misplaced index entries, pin cursors, and fail by a constraint of no kind (#29)
  - `IndexSource::Stored` takes an `IndexColumn` for each column of its key in place of a `KeyColumn`: that as `order`,
    and with `is_computed` whether the column is an expression or a virtual column.
  - `Instruction::DeleteKey` has the new field `may_be_missing`. With `false` it does what it did.
  - `ConstraintKind` has the new variant `Unspecified`.
- clear a stored tree without a cursor (#31)
  - `Instruction::Clear` has the field `cursor` alone: `count` and `is_counted` are gone. `Instruction::Count` before it
    gives the number of entries, and the new `Instruction::ClearTree` clears a stored tree whose rows count as changes.
- attach the new database of vacuum and list a program line by line (#34)
  - `Program::explain` gives an iterator in place of a `Vec`, which makes each line when it is asked for, since all of
    them together can take far more memory than the program.
- drop a tree beside a statement that uses no database (#38)
  - `Condition` has the new variant `PendingViolations`.
- run SQL within a statement (#42)
  - `TableFunction` is `HostedFunction`, and `RoutineBuilder::table_call` is `RoutineBuilder::hosted_call`, since such a
    function need not belong to a virtual table: a function of SQL can run programs too.
- store a real as an integer and fail by damage (#51)
  - `SubtypedValue` has the new field `is_stored_as_integer`. `From<Value>` sets it to `false`, so write
    `SubtypedValue { subtype, ..value.into() }`. A function that hands on its argument hands on the field too.
  - `Failure` has the new variant `Damage`.
- build on `rattlebell__sqlite_btree` 0.2.0 and `rattlebell__sqlite_vfs` 0.2.0 (#52)
  - `Machine::new` takes a `SharedVfs` and a `Btree` of these versions.
- show functions and virtual tables by their names (#67)
  - `VirtualTable::has_shadow` is gone. `Module::is_shadow_name` judges what stands behind the name of the table and an
    underscore.
- let a module declare its table by SQL (#69)
  - `SqlCompiler` has the new method `read_declaration`, and so has `HostStatement`.
  - `ColumnDeclaration` has the new fields `affinity` and `is_not_null`, which `ColumnDeclaration::new` sets to `None` and
    `false`.
  - `TableDeclaration::key` gives a `KeyDeclaration`, and `TableDeclaration::with_key` takes one in place of
    `without_rowid`. For the columns at some places write
    `with_key(KeyDeclaration::InsteadOfRowid(places.map(KeyTerm::new).collect()))`, and `key_instead_of_rowid` gives them
    back.
- read a changed schema within the statement that changed it (#66)
  - `SqlCompiler` has the new method `read_schema`, which `Instruction::ReadSchema` calls. One that does nothing and
    answers `Ok` leaves the schema as it knew it, and nobody else tells it of the change.
- open a machine to what a connection does beside programs (#71)
  - `Instruction::InsertRow` and `Instruction::Delete` have the new field `reported`, a `RowReport` for the update hook.
    With `None` they do what they did.
  - `Instruction::Step` has the new field `counted_as`, a `CountedStep`, which only the counters go by. With `None` they
    count nothing.
  - `MachineSettings` has the new field `instruction_limit`. `None` sets no bound, as before.
  - `MachineSettings` has the new fields `temporary_storage`, `temporary_limit_bytes`, `row_set_limit`, and
    `bloom_filter_limit_bytes`. What a machine writes to temporary files has a bound now, 16 GiB unless the settings say
    another one, and so has a set of rowids, 100000000 of them.
  - `Machine::set_progress_hook` takes an `Option` of the interval and the boxed closure, and `None` in place of
    `Machine::clear_progress_hook`, which is gone.
  - A stored record that is longer than `length_limit` is `VmError::TooLong` where it is needed as a whole. A value of
    it that is no longer than that is read as before.
  - `VmError` has the new variant `OutOfMemory`.
  - `ConstraintKind` has the new variant `CommitHook`, and `SorterError` the new variant `Interrupted`.
  - A walk over a whole tree and the merge of a sorter ask the progress hook too, so it is asked more often than by the
    count of the instructions.
- check the rows of a database against its schema (#72)
  - `Instruction::CheckIntegrity` has the new field `scope`, the `IntegrityScope` of `sqlite_btree`, and the new field
    `counts`, the registers that take how many entries each tree has.
- let a connection set what a PRAGMA sets (#74)
  - `MachineSettings` has the new field `is_query_only`. `false` keeps what it did.
- leave the encoding open until the first table (#81)
  - A database gets its encoding with the new `HeaderField::TextEncoding`, and no longer with its first page. So a program
    that makes the first table writes that beside `HeaderField::SchemaFormat`. It reads as 0 while the encoding is open.
  - Until then the new `Machine::set_open_encodings` changes the encoding of every database that has none in its header.
  - A program over an empty database fails with `VmError::EncodingDiffers` where its encoding is not the one that the
    database would get. It ran in any.
  - A program over an attached database of another encoding fails with `VmError::EncodingDiffers` also where the schema
    cookie is another one too, which was `VmError::SchemaChanged`, though no new program helps there.
- say as values which constraint was broken (#91)
  - `Failure::Constraint` holds a `BrokenConstraint`, which `unique`, `primary_key`, `rowid`, `not_null`, `named_check`,
    and their siblings make of names of the schema, in place of a kind and the end of the message. `Failure::ForeignKey`
    is the key that points nowhere, `Failure::Restrict` the one kept by RESTRICT, and `Failure::Unspecified` the bare
    `SQLITE_CONSTRAINT`, which was the kind `Unspecified` without a detail.
  - `StrictColumn` has the fields `declared_type`, `table`, and `column` in place of `description`.
  - `CallError` has the field `error` alone, and is made by `CallError::new(error, text)`, by `CallError::failed(text)`,
    by `CallError::with_constraint(error, broken)` for a module that says which constraint a row breaks, or from a
    `VmError`, which leaves the message to SQLite. `CallError::text` is a method, `CallError::or_text` gives an error a
    text where it has none, and `CallError::broken_constraint` gives the constraint that a failed statement broke.
  - `Machine::failure` gives the whole `CallError` with which a statement failed, in place of `Machine::message`. Its
    text is `machine.failure(statement).map(CallError::message)`. `Machine::describe` gives the same for the `VmError`
    of a call.
  - `ConstraintKind` has the new variant `Restrict`, whose code is that of `Trigger`, and is `#[non_exhaustive]`.
- lock several databases in one transaction (#93)
  - A program can name several databases to write them, and the transaction holds the lock of each. It changes at most one
    durable database, so `VmError::SeveralDatabasesWritten` is `VmError::SeveralDatabasesChanged` and comes with the
    first change of a second one, where it came before the first lock.
  - Such a program rolls back a copy of `Machine::copy_pages` that stands by half in a database it names, also where it
    is refused later.
  - `Instruction::VirtualCreate`, `VirtualDestroy`, `VirtualRename`, and `VirtualUpdate` have the new field `database`,
    the one that the table is in. It counts as changed before the module is called.
  - `HostStatement` has the new method `note_held_change`. A module with constraint support that keeps changes back until
    the commit calls it before the first of them, and a layer around a host hands it on.
  - `Instruction::ClearTree` leaves an empty tree as it is, and changes no database there.
- read every number of a database by one instruction (#94)
  - `Instruction::ReadDatabase` with a `DatabaseFact` takes the place of `ReadHeader` and `PageCount`:
    `DatabaseFact::Header(field)` is what `ReadHeader` read, and `DatabaseFact::PageCount` the number of the pages.
- tell within a statement whether the temporary database is open, and the size of the pages of a database (#94)
  - `HostStatement` has the new methods `has_temporary` and `known_geometry`, which one that stands around another one
    hands on. They answer as those of `Machine` do.
- leave it to the compiler of a connection how much stack is left (#98)
  - `SqlCompiler::read_schema` takes the database and the `SchemaRowUse` in place of a `SchemaRead`, which is gone. Its
    `is_nested` could not say how much the statement around has used.
  - Nested statements go at most 16 deep, where they went 100, and one more is `VmError::StatementsTooDeep`, where it was
    `VmError::CallsTooDeep`. That one is for the calls of routines alone, whose message speaks of triggers.
- end the transaction with a full disk where SQLite does (#97)
  - A full disk and a value that is too long cost the whole transaction, also one begun by hand, unless the program can
    write several rows and fail by itself. They undid the statement alone wherever it had a savepoint.
  - The new `ProgramBuilder::set_writes_several_rows` says whether it can write several, which counts as so without a
    call. The machine no longer looks for that in the instructions. So a hand-made program that changes one row of a
    virtual table says `false` there, or it takes a savepoint in a transaction begun by hand, with which a table that
    keeps rows in memory, such as one of FTS5, writes out each of them by itself.
  - The new `ProgramBuilder::allow_abort` says that a program can fail by itself where no instruction of it shows that.
- let what a function and a module are given grow without breaking them (#100)
  - `ColumnConstraint`, `ConstructorCall`, `Counters`, `FilterCall`, `FunctionCall`, `IndexConstraint`, `IndexQuestion`,
    `OrderTerm`, and `StatementCounters` are `#[non_exhaustive]`, so a pattern of one ends with `..`. What a test makes
    of them comes of the new `ConstructorCall::new`, `FilterCall::new`, `FunctionCall::new`, `IndexConstraint::new`,
    `IndexQuestion::new`, and `OrderTerm::new`, and the counters of their `Default`.
  - A table that stands around another one lends its `FilterCall` on by the new `FilterCall::reborrow`, so a field of a
    later version goes with it.
  - `ConstraintOperator`, `ConstraintSubject`, `DeclarationError`, and `RowsWanted` are `#[non_exhaustive]` too, so a
    `match` over one needs an arm for the rest.

### Features

- let readers go on while a writer commits (#83)
  - Several machines use a database in WAL mode at the same time. A statement that would write after another one
    committed since the transaction began fails with the code 517, `SQLITE_BUSY_SNAPSHOT`.
  - `ResultCode::PROTOCOL` is `SQLITE_PROTOCOL`, and a log that another program recovers is 261,
    `SQLITE_BUSY_RECOVERY`. A log whose index needs a program that can write it is 1288, `SQLITE_READONLY_CANTINIT`,
    where it was `SQLITE_CANTOPEN`.
- use one database in WAL mode from several connections (#84)
  - `ResultCode::BUSY_SNAPSHOT` is the code 517, `SQLITE_BUSY_SNAPSHOT`.
- tell a log that needs write access from a missing file (#92)
  - A log that is missing in a folder where the user may not create one is 1544, `SQLITE_READONLY_DIRECTORY`, where it
    was `SQLITE_CANTOPEN`.
  - `VmError::needs_log_rights` tells whether a log needs write access, whatever the code is.
- tell a journal that needs write access from other failures (#92)
  - The first change of a transaction in a folder where the user may not create the journal is 1544 too, where it was
    `SQLITE_CANTOPEN`. `VmError::needs_journal_rights` tells it, whatever the code is.
  - A database beside a journal that may have to be played back and that the user may not read is 776,
    `SQLITE_READONLY_ROLLBACK`, for a machine that only reads. Outside of WAL mode an empty journal or log that the user
    may not read is in nobody's way. Both were `SQLITE_CANTOPEN`.
- add Bloom filters (#20)
- find misplaced index entries, pin cursors, and fail by a constraint of no kind (#29)
  - `Instruction::DeleteKey` finds the entry of a row also where a computed column of the index has another value in it
    than the row gives now. Its key has a value for each column of such an index, which `build` checks. As in SQLite,
    this holds for the first 64 columns of the key, and not for a UNIQUE index whose key is known to be never NULL: a
    program declares that one without a computed column, and deletes from it by the key without the rowid.
  - `Instruction::DeleteKey` with `may_be_missing` passes over an entry that is not there, as SQLite does under
    `PRAGMA writable_schema`.
  - `Instruction::PinCursor` keeps the tree of a cursor from a change through any other one until
    `Instruction::UnpinCursor`. Such a change fails with the new `VmError::TreePinned`, `SQLITE_CONSTRAINT_PINNED`.
  - `ConstraintKind::Unspecified` is the bare `SQLITE_CONSTRAINT`, with the message `constraint failed`.
  - `RoutineBuilder::filling_cursor` gives a cursor for entries that come in the order of their index, whose pages it
    leaves full.
- clear a stored tree without a cursor (#31)
  - `Instruction::ClearTree` takes every entry out of the tree at a `Root`, as `OP_Clear` does. `Instruction::Clear`
    stays for the tree of a cursor.
- attach the new database of vacuum and list a program line by line (#34)
  - `Machine::attach_copy` adds the database that a `VACUUM` fills, under an id that the caller names. A transaction may
    write it beside a durable database.
- drop a tree beside a statement that uses no database (#38)
  - `Condition::PendingViolations` holds while more violations of foreign keys came than went by the end of the
    transaction, which is what `ALTER TABLE … DROP CONSTRAINT` asks. `Condition::NoViolations` asks for a count of
    exactly 0, and a `DROP TABLE` can bring it below that.
- run SQL within a statement (#42)
  - `HostStatement::prepare_sql` takes the text of a statement and has the `SqlCompiler` make its program, which the
    connection gives to `Machine::set_sql_compiler`. A step has it compiled anew where the schema changed.
    `TextSettings` says whether the text may name a virtual table, and whether it is held to the trust of a view.
  - `HostStatement::run_to_end` runs a statement to its end and answers its rows, and `HostStatement::column_count` and
    `Program::column_count` tell how many columns they have. `Row::to_values` copies one.
  - `VmError::LockedVirtualTable` is `SQLITE_LOCKED_VTAB`, for a virtual table that takes no change under a scan.
- sort within the statement of a virtual table (#47)
- store a real as an integer and fail by damage (#51)
  - `Instruction::StoreAsInteger` lets a record without affinities hold a real as the integer it stands for, as SQLite
    does with a column of the type REAL in RETURNING.
  - `Failure::Damage` ends a statement that found the database damaged itself with the new `VmError::DamageFound`,
    `SQLITE_CORRUPT`, and the message `corrupt database`. The transaction goes on behind it.
- tell which schemas a statement changed (#49)
  - `Machine::take_changed_schemas` names the databases whose schema has to be read anew, also after a change that was
    undone, whose cookie the next one gives to another schema. `SqlCompiler::forget_schemas` names them to the compiler.
  - `HostStatement::run_each` hands out the rows of a statement one by one.
  - `ROLLBACK TO` ends every statement over a database whose schema the transaction changed, also where the change came
    before the savepoint, as in SQLite.
  - `VmError::DamagedSchema` and `VmError::Unauthorized` are `SQLITE_CORRUPT` and `SQLITE_AUTH`, for a compiler that
    reads a damaged schema or asks an authorizer.
- exchange all pages, and tell what a connection asks of them (#59)
  - Where the flag of `Waiting` of the pager ends a wait for a lock, the answer is `VmError::Interrupted`, and a
    `COMMIT` that waited is rolled back.
- show functions and virtual tables by their names (#67)
  - `VirtualTable` has a `Debug`, which prints its module, its database, and its name, but not its arguments, since these
    can hold what does not belong into a log.
- let a module declare its table by SQL (#69)
  - `HostStatement::read_declaration` has the `SqlCompiler` read a CREATE TABLE and gives the `TableDeclaration` of it,
    as `sqlite3_declare_vtab` does, for a module whose columns come of the arguments of the table.
  - `ColumnDeclaration::is_not_null` is a column that the module declares NOT NULL. Whoever plans a query may rest on
    it, and nobody checks what the module gives.
  - `ColumnDeclaration::affinity` is the affinity of a column that its type does not tell, as that of an `ANY` in a
    `STRICT` table.
  - `KeyDeclaration` is the key of a table with a rowid too, and each `KeyTerm` in it has a collation and a direction.
- let a connection change its bounds and make codes of its own (#66)
  - `Machine::change_settings` changes the `MachineSettings` from the next instruction on.
  - `Machine::defers_foreign_keys` tells whether immediate foreign keys wait, which the end of a transaction turns off.
  - `Program::instruction_count` tells how many instructions a program has, and `Program::byte_count` about how many
    bytes it takes, for whoever keeps programs.
  - `ResultCode::new` makes the code of a failure that no `VmError` stands for, and `ResultCode::primary` gives the one
    of its whole family.
  - `Machine::run_each` runs a statement to its end, hands out its rows one by one, and forgets it.
  - `Machine::has_joined` tells whether a virtual table takes part in the transaction, so that its handle has to stay.
- read a changed schema within the statement that changed it (#66)
  - `Instruction::ReadSchema` has the `SqlCompiler` read a schema as `OP_ParseSchema` does. One that cannot be read
    fails the statement, which undoes its change. `Machine::take_changed_schemas` does not name one that was read so.
  - `VmError::TooManySchemaObjects` is for a compiler that finds more objects in a schema than its limit.
- open a machine to what a connection does beside programs (#71)
  - `Machine::with_trees` lends the trees of a database that nobody uses, for its journal mode, a checkpoint, and the
    form of a new database.
  - `Machine::reader` gives the pages of a database as the new `DatabaseReader`, and `Machine::copy_pages` puts those of
    another machine in place of its own, in steps, for a backup.
  - `Machine::read_apart` runs programs that read for the connection itself, such as the ones that fetch a schema, and
    leaves no lock behind them within a transaction. What a `SqlCompiler` reads for a statement leaves none there either.
  - `Machine::replace_with_copy` puts the pages that a `VACUUM` wrote in place of the old ones within the transaction.
  - `Machine::pager_settings`, `change_pager_settings`, and `set_waiting` read and change how the pagers work, also while
    statements run.
  - `Machine::set_update_hook`, `set_commit_hook`, and `set_rollback_hook` tell an application of changes, commits, and
    rollbacks, and let it refuse a commit. Each takes its boxed closure in an `Option`, and `None` takes the hook away.
  - `Machine::statement_counters` says what the runs of a statement did: full scans, the filling of automatic indexes,
    sorts, instructions, and what its Bloom filters spared.
  - `Instruction::RewindSorted` begins to read an ephemeral index that holds rows in order, and counts as a sort, as
    `OP_Sort` does.
  - `MachineSettings::instruction_limit` bounds the instructions of a run, past which it is
    `VmError::TooManyInstructions`.
  - `Machine::open_blob`, `blob_length`, `read_blob`, and `write_blob` read and write a text or a blob in parts, which
    `Instruction::LocateValue` finds.
  - `DatabaseReader::is_written` says whether a backup out of the database could take what is not committed.
  - `MachineSettings::temporary_limit_bytes` bounds the temporary files of a machine together: ephemeral trees, the
    temporary database with its journal, and sorters. Past it a statement fails as on a full disk.
  - `MachineSettings::temporary_storage` keeps those files on disk or in memory, by the new `TemporaryStorage`, and
    `Machine::drop_temporary` closes the temporary database, as a change of `PRAGMA temp_store` does.
  - `MachineSettings::row_set_limit` bounds the memory of a set of rowids, past which a statement is
    `VmError::OutOfMemory`, and `bloom_filter_limit_bytes` that of a Bloom filter, past which the filter is left out.
- name the primary result codes (#71)
  - `ResultCode` has a constant for each of them, such as `ResultCode::BUSY` for `SQLITE_BUSY`.
- check the rows of a database against its schema (#72)
  - `Instruction::JumpIfDamaged` and `Instruction::JumpByColumnType` look at the header of a stored record, without its
    values.
  - `Instruction::SeekNearKey` finds the entry whose computed reals differ from a key in their last bits, and
    `Instruction::EntryRowid` reads the rowid of an entry.
  - `StrictType::stored_types` gives the types of the values that a record holds for a column of a STRICT table, and
    `ValueType::name` what `typeof` answers.
- let a connection set what a PRAGMA sets (#74)
  - `MachineSettings::is_query_only` has each statement fail that would write, as `PRAGMA query_only` does.
  - `Machine::set_secure_delete` and `change_new_database` change what becomes of deleted bytes and what an empty
    database is made of, at any time, `Machine::known_geometry` tells the size of the pages without a look at the file,
    `Machine::release_memory` gives the memory of all caches back, and `Machine::has_temporary` tells whether the
    temporary database is open.
  - `Machine::checkpoint` copies the log of a database into it, also within a transaction that has not used it.
  - `DatabaseReader::form` and `has_changes` tell of a database and the transaction over it.
- detach a database beside others that are in use (#74)
  - `Machine::detach` gives a database back while a statement runs over another one, and within a transaction that has
    not reached it, as `DETACH` of SQLite does. Both were `VmError::DatabaseInUse`.
  - `Machine::is_statement_running` tells whether a statement stands between its beginning and its end, which a `VACUUM`
    refuses, and `Machine::set_last_insert_rowid` sets what `last_insert_rowid()` answers.
- let a module stand around another one (#76)
  - `ConnectedTable::into_parts`, `Row::new`, and `FilterCall::lists` with the new trait `ListSource` let a module change
    what passes between another one and the machine, such as the encoding of the texts.
- end a transaction whatever the progress hook says, and give the counters away (#76)
  - A statement with an `Instruction::Transaction` does not ask the progress hook, nor does what virtual tables run
    within it, so a yes that is there keeps no transaction from its commit or its rollback.
  - `Machine::hasten_progress_hook` has the hook asked before the next instruction, for an interrupt between two steps.
  - `Machine::take_statement_counters` answers the counters of a statement and begins them anew, and `StatementCounters`
    has `+=`, for whoever sums them over several programs. `Machine::cache_counters` gives the `CacheCounters` of all
    databases together.
- give a statement all of its values in one call (#77)
  - `Machine::bind_all` gives the parameters their values in their order, from the first one on, each as
    `Machine::bind` does, and ends at the first that is refused.
- write out what virtual tables hold back (#77)
  - `Instruction::VirtualSettle` has each virtual table write out what it keeps in memory for the end of the
    transaction, such as the terms of FTS5, for whoever copies the pages of a database within one by `Machine::reader`.
- end the scan of a virtual table before its last row (#89)
  - `Instruction::VirtualClose` ends it, for a program that changes the table behind the one row it looked for: a module
    can refuse a change while a scan stands on a row, as an R*Tree does.
- read every number of a database by one instruction (#94)
  - `Instruction::ReadDatabase` also tells the size of a page, how many pages are free, the most that there may be, the
    version of the data, the mode of auto-vacuum, and whether there is a write-ahead log.
- let a module look at the constraints on one of its columns (#94)
  - `IndexQuestion::constraints_on` gives those on one column, each with its place, its operator, and whether it is
    usable, for a module whose hidden columns are the arguments of its table.
- say that a compiler does not take the SQL within a statement (#94)
  - `VmError::Unsupported` is for a `SqlCompiler` that lacks what SQLite has. Its code is 1, since SQLite has none for it.
- let a connection be lent to one user after another (#99)
  - `Machine::reset_counters` sets the counters to 0.
  - `Machine::take_edited_schemas` names the databases of which a statement wrote rows of the schema without a word, as
    an `UPDATE sqlite_schema`.
- tell the attached databases from those that every connection has (#99)
  - `DatabaseId::is_attached` answers it.
- tell a planner what functions over windows need (#109)
  - `Instruction::ResetAccumulator` has an accumulator begin anew without asking for its value, for a frame that is
    computed from its first row again.

### Fixes

- read and write a part of an open value by its own pages (#77)
  - `Machine::read_blob` and `Machine::write_blob` go to a page that a call came by before without those before it.
    Each call went along the value from its start, and a write along all of it.
  - Behind a rollback they answer `VmError::AbortedByRollback`, as SQLite does, in place of `VmError::Aborted`.
- give the message of SQLite for every failure (#24)
  - A statement that fails with an error alone has the message that SQLite prints for its code, such as `database is
    locked` or `constraint failed`. The error itself still says what happened, but for `VmError::Failed`, which knows no
    more and prints `SQL logic error` too.
  - A virtual table whose constructor fails with an error and no text of its own gets `vtable constructor failed: ` with
    its name.
- drop a tree beside a statement that uses no database (#38)
  - `Instruction::DropTree` and `Instruction::RequireNoOther` pass over a running statement that names no database and no
    virtual table and has no `Instruction::Transaction`, such as a `VALUES (1), (2)` that stands on its first row. It was
    `VmError::Locked`.
- follow the jumps of a program to tell whether it changes one row (#62)
- check the rows of a database against its schema (#72)
  - `Instruction::Column` reads a value that stands before a damaged overflow page. It was an error of the code
    `SQLITE_CORRUPT`.
- let a `VACUUM` commit without the commit hook (#76)
  - While a copy of `Machine::attach_copy` is there, no commit asks the hook of `Machine::set_commit_hook`, as in
    SQLite. It was asked for the database that the `VACUUM` puts the copy into.
- keep the count of changes behind a read that settles tables (#80)
  - Where a virtual table writes out what it holds back before a statement that only reads, `changes()` stays that of
    the statement before. It was that of the last program of the table.

## 0.2.0

### Breaking changes

- run virtual tables (#16)
  - `FunctionError` and `FunctionErrorKind` are gone: a function and a virtual table fail with a `CallError`, which holds
    a `VmError` and the text.
  - `ScalarFunction`, `AggregateFunction`, and `WindowFunction` are the types of closures in place of traits, held as
    `Arc<ScalarFunction>` and so on. The name of a function is the first argument of `RoutineBuilder::scalar_call` and
    `RoutineBuilder::accumulator`.
  - `WindowAccumulator` has a `step` and a `finish` of its own and is no `Accumulator` any more. Its `finish` gives the
    `value` where an implementation writes none.
  - `FunctionContext::new` takes the `StatementMemory` in place of the time of the step.
  - `Instruction::SetNullRow` and `Condition::OnNullRow` take a `JoinCursor`, which every cursor of a tree turns into.
  - `OtherStatements` is gone. `Instruction::RequireNoOther` has no operand and counts every other statement, and
    `Instruction::RequireNoWriter` counts those that change the tree it names.
  - `VmError`, `Instruction`, and `BuildFault` are `#[non_exhaustive]`.

## 0.1.0

### Features

- add the package rattlebell__sqlite_vm (#8)
