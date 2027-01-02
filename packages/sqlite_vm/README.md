# @rattlebell/sqlite_vm

The program a statement of [SQLite 3](https://sqlite.org/opcode.html) becomes, and the machine that runs it over the
trees of `sqlite_btree`, for Rattle: the values of SQL with their affinities, conversions, comparisons, and operators,
typed instructions with a builder that checks them, transactions with savepoints and conflict clauses, the types of the
functions a program calls, the traits of virtual tables, and a sorter that goes to a temporary file. It parses no SQL,
resolves no name, and chooses no plan: the planner builds programs with the builder.

## What is proven

`bell check` proves the claims below. Those about the builder and the machine are about what they decide, over values
alone, and not about how they carry that out. Each contract stands beside its function, in the words of `specs/`.

Of the numbers in texts. These functions are total, for any bytes and any real:

- **The integer that a text begins with** is exactly what `parse_integer` gives, in each encoding. White space may stand
  before it. An integer that no `i64` holds gives the nearest one that an `i64` does. The extent says `None` exactly
  where the text begins with no integer, `TooLarge` or `JustTooLarge` where no `i64` holds it, whatever stands behind
  it, and else `Whole` exactly where nothing but white space does.
- **The real that a text begins with** is there for `parse_real` exactly where SQLite reads one, and its form and extent
  are exactly those of SQLite. The real has the sign of the text and is never a NaN. It is exact for an infinity, for a
  number whose digits are all 0, and for digits alone that write an integer below 2^53.
- **The digits of a real** are `None` for `RealDigits::of` exactly where it is an infinity or a NaN. Else there is at
  least one and no more than the count and the limit ask for, where each of these asks for one at least. Where the
  places that the count asks for all stand before the first digit, nothing is said of how many there are. Neither the
  first nor the last is a 0, but for the number 0, which has the digit 0 alone. It is negative exactly where the real is
  below 0.
- **The text of a real** is `NaN`, `Inf`, or `-Inf`, and for any other real exactly the layout of `%!.17g` with its
  digits, 17 at most: with a power of ten where more than 3 zeros would stand behind the point before the first digit,
  or more than 17 digits before the point, and always with a digit on each side of the point.

Of the values of SQL. These functions are total, but for `ValueOrder::holds` and `ValueOrder::compare`, which end and
never panic where the collation is one of SQLite itself:

- **The type of a value** is exactly the one of `typeof`, for which a NaN is NULL, and `ValueType::name` is the word for
  it.
- **A value read as another type** counts by the number it begins with where it is a text or a blob. `integer_of` leaves
  out the fraction of a real and gives the nearest integer that an `i64` holds. `real_of` gives the nearest real of an
  integer. `number_of` gives an integer where digits alone stand for one that an `i64` holds and no NUL ends them, the
  integer 0 where there is no number, and else the real. `truth_of` is true exactly where the number is not 0, and
  `text_of` gives the text that SQL writes for a number, and the bytes of a text or a blob. NULL is 0, 0.0, or `None`.
- **A text that is a number as a whole** becomes that number in `whole_number_of`, and everything else stays as it is,
  the text `Inf` too. Digits that an `i64` holds are exactly their integer. Digits that a NUL ends are an integer only
  from -2^51 up to below 2^51.
- **An affinity** converts a value exactly where SQLite does. NULL and a blob stay as they are, and so does a text that
  is no number as a whole. A real becomes an integer only where one equals it, and -0.0 never does.
- **`CAST`** converts every value but NULL, at any loss: to an integer, a real, and a blob as `integer_of`, `real_of`,
  and `text_of` read it, and to a text as `text_of` does, without the half of a unit that UTF-16 can end with. Under
  `NUMERIC` a text or a blob becomes the number it begins with, an integer wherever that is close.
- **A column of a `STRICT` table** takes a value, in `StrictType::take`, exactly where `StrictType::stored_types` names
  the type of what the affinity of the column made of it, or leaves every type open.
- **A comparison** is `None` exactly where a side is NULL and it is neither `Is` nor `IsNot`, whatever the collation is.
  Under one of SQLite itself it answers by the order that `ValueOrder::compare` gives the two values once the affinity
  has converted them: NULL before the numbers, which order by their exact values, then the texts by the collation, then
  the blobs.
- **An operator** has its exact result. `+`, `-`, `*`, and `/` of two integers give an integer where an `i64` holds it.
  For all other numbers they take each side as a real, as `real_of` does, and give the correctly rounded result of the
  two reals. A NULL gives NULL, and so do a NaN and a division by 0. `%`, `~`, `&`, `|`, and the shifts take each side
  as an integer. `NOT`, `AND`, `OR`, and `IS TRUE` with its kind follow the three-valued logic. Nothing fails but `||`,
  and that exactly where its text would be longer than the limit.

`lemmas/Laws.antt` holds laws for the proofs of a caller, who imports it from
`Rattle.rattlebell__sqlite_vm.specs.Lemmas.Laws`:

- An integer that an `i64` holds reads back from its text in each encoding, with nothing left behind it, and the text of
  a finite real is ASCII and has a point in it.
- An affinity does not change again what it gave, but for a real that is -2^63. A text such as `-9223372036854775809`
  becomes that real under `NUMERIC` and `INTEGER`, and the second time they make an integer of it, as SQLite does.
- Of a comparison and its opposite exactly one holds, whatever the order is, so a `NOT` can go into one.
- A new rowid lies above the largest one of the table and above the highest one it ever had.
- A Bloom filter never rules out a key that went in, whatever goes in behind it. Two keys whose values are equal under
  `BINARY` have the same hash, also an integer and the real equal to it, so where one is in, the other is not ruled out.
- No plan of a virtual table loses a row by a `LIMIT` or an `OFFSET` that the table counts too early: the statement
  reads exactly the rows it asks for. The law takes as given what each side does. The table gives only rows that pass
  the constraints its plan uses. It passes over the rows of an `OFFSET` exactly where its plan says `is_checked` of it,
  and it stops at a `LIMIT` that its plan uses, or behind the rows of both where it leaves the `OFFSET` to the
  statement. The statement checks the other constraints, sorts where the plan is not `is_ordered`, passes over the
  `OFFSET` where the table does not, and stops at the `LIMIT`. Both sides read a negative `LIMIT` as none and a
  negative `OFFSET` as 0. An `OFFSET` above 0 has to be one of the constraints, and the rows of a plan that is
  `is_ordered` have to come in order. This also holds where the table is called once for each value of a list.
- The columns that went into a `UsedColumns` are all in it, and before column 63 no other one is that was not before.
- The keys by which a sorter orders its records have a total order under the collations of SQLite itself.

Of the program that a builder makes:

- **A built program**, one that `ProgramBuilder::build` gives, has a main routine, which takes no arguments. Behind
  every instruction that can go on stands another one of its routine. The program has the databases, the number of
  parameters, and as many routines as its builder was given.
- **What an instruction names** is there: every register, cursor, label, coroutine, subroutine, row set, Bloom filter,
  accumulator, function, order, parameter, database, and virtual table. A cursor is of the kind it was declared as, and
  a column is one of its cursor or of its virtual table. A database whose trees, header, or schema an instruction
  changes itself is one that the program writes, and a virtual table whose rows it changes is one that can be written.
  The database of an instruction over a virtual table only has to be named.
- **A call** names a routine other than the main one and passes as many arguments as that one takes. Only the main
  routine gives rows.
- **A cursor** stands on what is there, a tree of a database that the program names, one of its own, or a connected
  virtual table. It has at most 65,535 columns, and its key no more than its records. An instruction that looks for a
  key of it passes no more values than that key has columns.
- **A Bloom filter** has 1 to 10,000,000 bytes, and what is put in or looked up has as many values as it was made for.
- **A range of registers** gives registers of its own alone. `RegisterRange::get` and `RegisterRange::part` answer
  `None` exactly where it has fewer, and can panic only where an index overflows.
- **A handle that becomes one of a wider kind** stands for the same thing: a register for the range of itself alone, and
  a cursor for that same cursor.
- **A ring of calls** in a program is found exactly where a routine can come back to itself, by its own call or by those
  of others. It is one of the reasons why a statement keeps a journal.

Of the machine. These decisions, and the search for a ring, are functions within the package and no part of its API, in
`src/core/`. Each ends, and none panics but for the two that count the changes of a transaction, which do so past
`u64::MAX` changes.

- **A statement that ends** commits its transaction with what it changed only after no failure or `FAIL`, and only where
  no foreign key is violated. It commits without that only where no key was violated before the statement. A transaction
  that met damage is never committed, be it before the statement or by it, nor one whose statement runs within another.
  What becomes of the transaction, what the statement is refused for, and whether the transaction counts as damaged from
  then on is stated for every case.
- **A `COMMIT`** goes through exactly where a transaction was begun by hand, no statement writes, no foreign key is
  violated, and no damage was met. Else it names what is in the way, a violated key before the damage.
- **The order of a commit** has each database that the transaction writes once: copies, then the durable ones with the
  changed one in front, then the temporary one. Of the durable ones only the first can fail the commit, and nothing
  behind it can: another durable one is undone alone, and the temporary one loses its changes.
- **A commit that fails** leaves the transaction open exactly where another program is in its way and the transaction
  was begun by hand. A step of a copy leaves its transaction open exactly where that is sound and either a part of the
  copy is left or another program is in the way.
- **The changes of a transaction** are of one durable database at most: a change of another one is refused. One that did
  not come about is taken back, unless another change was noted behind it.
- **Whether a foreign key is violated** is told by two counts, for which SQLite has three rules. A commit wants
  their sum to be 0, a jump of a program wants each to be 0, and the drop of a constraint wants neither to be above 0.
  Each answer follows its rule, and a sum too large for an `i64` is a violation.
- **A statement that could not begin** rolls the transaction back exactly where its files failed or the failure costs
  it. One that begins gets a savepoint exactly where its changes may have to be undone without those of others.
- **A statement nested in another one** that begins to write makes the outer one write with it exactly where that only
  read so far and is not at work for the transaction as a whole. A failure of the nested one ends every statement around
  it exactly where it cost the transaction or was an interrupt, else the next one alone where a row was given out
  before, and else none.
- **A virtual table** hears of a savepoint that opens, but not of one of a statement that runs within a call of it, nor
  of one of a statement that calls no virtual table. It hears that one is released or gone back to exactly where it
  knows of it.
- **What `changes()` shows** is the count of a statement that ended well or by `FAIL` and left the transaction in place,
  and 0 after any other.
- **A database for one call alone**, such as a checkpoint or a step of a backup, is given exactly where no transaction
  was begun by hand, no running statement names the database, nothing written to it waits for a commit, and no virtual
  table takes part in the transaction.
- **A database can be detached** exactly where it is an attached one, no running statement names it, the transaction
  does not write it, and none that was begun by hand has reached it.
- **The pages of a database can be exchanged** exactly where a transaction begun by hand writes it and no running
  statement over either database, no savepoint, and no virtual table needs the old ones. A refusal says which of the two
  is missing.
- **A change of a schema** is told to the compiler once and to the connection once. What the compiler heard the
  connection still hears, and what the connection heard the compiler hears no more. A rollback tells both again exactly
  where the last change of the transaction is among what it undoes.
- **Temporary files** never grow past their limit together. Each is counted with its new size, or refused, and then
  nothing changes. One that does not grow is refused only where its bytes were not counted before. No sum overflows.
- **The name of a savepoint** means the youngest one that has it, but for the case of A to Z, and is unknown only where
  none has it. A release closes exactly that savepoint and the younger ones. A rollback to it closes the younger ones
  alone and brings back what was noted as it was opened.
- **What a record holds** is the value as the affinity of its column converts it, but that a real of a column of the
  affinity `Real` is an integer there exactly where six bytes hold the one equal to it, and never for -0.0.
- **A seek by rowid** reaches exactly the rowids that its bound takes beside the value, and it looks to the same side. A
  text that is a number as a whole counts as that number, which is not rounded, so a real can lie between two rowids.
  Any other text comes after every rowid, and so does a blob. Beside NULL no rowid is reached.
- **The rowid of a new row** is exactly one more than the largest one of the table, and with `AUTOINCREMENT` than the
  highest one that it ever had where that is more. Behind the largest `i64` the table counts as full with
  `AUTOINCREMENT`, and without it a random rowid is tried, one from 1 to 2^62.
- **What a Bloom filter rules out** is exactly a key whose one bit is not set. Each key that goes in sets its own and
  takes none away. A filter that has no memory for its first key rules out nothing until it is cleared.
- **The rows that `LIMIT` and `OFFSET` need** together are exactly their sum, where an offset below 0 counts as 0, or
  all of them where the limit is not above 0 or no `i64` holds the sum.

Of a call of a routine as it runs. These steps are no part of the API either. Each panics only for a handle that the
routine does not have, or where no instruction is left.

- **Where a call stands** stays within its routine: the next instruction, where each subroutine goes back to, and where
  each coroutine goes on. This holds for every step, for a label that the routine has and a call that stood within it
  before, and for going on behind an instruction that can, in a routine that ends as a built one does.
- **A step** goes exactly where its instruction says and changes nothing else. A `Return` goes behind the last `Gosub`
  of its subroutine, a `Yield` behind the `Resume` it answers, and a `Resume` of a coroutine that runs or has ended to
  `if_ended`. A `Once` is a first pass exactly one time in a call.
- **The registers of a call** are as many as its routine has, to its end. It begins with its arguments in the first ones
  and NULL in the others, and a write changes only the registers it names.

Of a virtual table. Every function of `TableDeclaration` is total, and so are `CheckedPlan::plan`, the two of
`UsedColumns`, and the check of a plan, which is in `src/core/` and no part of the API:

- **A declaration** has 1 to 2000 columns, of which no two have one name. Its key names columns of it, at least one. A
  key in place of a rowid names no column twice under one collation, where a term without a collation has that of its
  column. In the names of columns and collations the letters A to Z equal a to z. `TableDeclaration::new` and
  `TableDeclaration::with_key` refuse exactly what breaks this, each fault by its own error, and a declaration gives
  back what it was made of. `TableDeclaration::key_instead_of_rowid` is `None` exactly for a table with a rowid.
- **The plan of a table** is taken exactly where it uses constraints of the question that are usable, each once at most,
  takes a list at once only where there is one, and counts no row too early. One that uses a `LIMIT` uses every other
  constraint, one that uses an `OFFSET` every one but the `LIMIT`, and neither gets the values of a list one at a time
  or leaves rows to sort: it is `is_ordered` where the question wants an order. SQLite takes one that is not and gives
  other rows than the statement asks for. Where a plan counts too early but is sound beside that, the question is asked
  again without the two.
- **A `CheckedPlan`** is what the table answered. Only where it gets the values of a list one at a time, its rows come
  neither in order nor as one at most, whatever the table said.
- **`UsedColumns`** has each column that went in. From column 63 on it has all where one of them went in.

Of a sorter. `Sorter::order` is total and gives the order it was made with. The last three claims hold as long as all
records that came in are in memory:

- **A record** is refused as `SorterError::Record` exactly where it does not read as values without a fault, or has
  fewer of them than the key has columns. This changes nothing. Any other error of `insert` is a failure of the sorter.
- **A failure** is repeated by `insert`, `sort`, and `next` until `clear`, and they change nothing meanwhile. An error
  of the file becomes `SorterError::Vfs`. `Sorter::new` and `clear` give a sorter without a record and without a
  failure, and no call changes its order or its settings.
- **What a sorter holds** is every record that came in since it was made, in that order. `clear` forgets them, and so
  does the first `insert` behind a `sort`. They leave the memory only where they would count for more than
  `SorterSettings::memory_limit` together with the next one, each with 48 bytes beside its own. A record alone never
  does.
- **The sorted records** are each of these once. Under the collations of SQLite itself they come in the order of their
  keys, and those with equal keys in the order they came in. `sort` goes to the first of them and answers whether there
  is one, also when it is called again, and returns no error.
- **The record it stands on** is what `record` gives, and `None` before `sort` and behind the last one. `next` goes to
  the one behind it and answers whether there is one.

Of the runs that a sorter writes to its temporary file, each of which is a part of its records. These steps are no part
of the API. But for what is said of any bytes that a file gives, the claims are about one that gives back what was
written to it, and about the collations of SQLite itself where they speak of an order or of equal keys:

- **A run** holds its records once each, in the order of their keys, and those with equal keys in the order they came
  in. It lies behind the runs before it, and to write it changes none of them.
- **What is read of a run** is each of its records as it was written, whatever their lengths and the size of the buffer
  are. Whatever bytes the file gives, a read never goes past the end of its run, and a run that ends within a record is
  refused as damage. No bytes make the window over a run panic. Where the file holds the run, only a failure of the file
  can end the read early.
- **A merge** gives the records of its runs once each, in the order of their keys, and of two with equal keys first the
  one of the older run.
- **A pass** makes one run of each 16 neighbours. Together the new runs hold the same records in as many bytes, those
  with equal keys in the order they had, and they lie where none of the old ones does. After the passes at most 16 runs
  are left.
- **The room in the file** is bounded whatever bytes the file gives. A pass that ends without an error writes at most as
  many bytes as the runs take that it reads. After such passes only the first bytes of the file have changed, at most
  twice as many as the runs took before them.
- **The sort as a whole** puts all records in the order of their keys, and those with equal keys in the order they came
  in: where each part of them went into a run, passes went over the runs, and a merge of what these left gives one
  record after the other until there is none. This is the law `sorts_by_parts` in `lemmas/Passes.antt`.

`DatabaseId::is_attached` answers `true` exactly for a database that is neither the main nor the temporary one, and
`SubtypedValue::from` gives the value with nothing noted beside it. `Number::into_value` gives the same number as a
value, and `ValueOrder::new` holds what it was given. They are total, as is `RegisterRange::len`, so a `#[total]` caller
can call them.

Not proven: every other function is partial, and one not named here states no contract, so a `#[total]` caller cannot
call it yet. `ProgramBuilder::build` is partial as well, and nothing is proven of an `Err` of it: neither that it
refuses no sound program, nor which of several faults it answers. Of a built program it is not proven that no database
is named twice, or that the limits on parameters and registers hold. Nor is it proven that the order a key in registers
goes by, one of `RoutineBuilder::key_order`, has a column for each of its values, and that what is compared with that
key has no more values than the order has columns.

Where a text has a point, an exponent, or an integer of 2^53 or more, it is not proven how close the real comes to the
number that stands there, nor that two calls of `parse_real` on that text give the same one. So neither is it proven
that two conversions, comparisons, or operators read the same real from it. Of a real it is not proven which digits it
has, nor that it reads back from its text. SQLite does not always take the nearest real, nor the closest
digits, and no document says how far off it may be. Tests alone try samples of both: that a real other than -0.0 and a
NaN reads back from its text bit for bit, and that the real of a text and the digits of a real are those of SQLite.

Under a collation of the caller nothing is proven of an order, nor that a comparison ends.

Of a virtual table it is not proven that its module gives only rows that pass the constraints it took, in the order its
plan says, nor that it counts as its plan says. Nor is it proven that the planner hands over every condition of a
statement beside its `LIMIT` and none that says less than the statement does, and it can hand over one that does for a
comparison of rows. Nor is it proven that the statement checks, sorts, and counts what the plan leaves to it. The law on
the `LIMIT` takes all of this as given.

Of a sorter that has put records into its temporary file the calls themselves promise nothing about them. What is proven
of the records in its runs takes as given that the file gives back what was written: a read of an open file has no
contract, and the place for one is `TracedFile::read_at` in `rattlebell__sqlite_vfs`. Nor is it proven that the sorter
hands every record to a run before it forgets it, and that it reads the last merge to its end, which the law on the sort
as a whole takes as given too. Of a pass it is not proven that only the file or an interrupt makes it fail, nor how much
it wrote where it did. Nor is it proven that `sort` ends without a panic, but each comparison that it makes does under
the collations of SQLite itself.

That the machine asks for each decision with what is true of the transaction, and does as it says, is tested and not
proven, and so is that the builder hands the search for a ring every call of the instructions. Nor is it proven that the
bytes that the machine counts are the sum of all open temporary files, since each contract is about one call. Nor that
the machine moves each call in its own routine and with the handles of that, what a copy of registers leaves in them, or
that reading a register as a borrowed value cannot panic.

## Example

`SELECT a FROM t WHERE a > 2`, for a table whose root is the page `root`, in the database `btree` over the files `vfs`:

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{Collation, PageNumber, TextEncoding, Value};
use rattlebell__sqlite_vm::{
    Affinity, BuildError, Comparison, Condition, CountedStep, DatabaseId, DatabaseUse, Direction, Instruction, Machine,
    MachineSettings, Program, ProgramBuilder, RegisterComparison, Root, Step, TableSource, VmError,
};

fn rows_above_two(root: PageNumber, schema_cookie: u32) -> Result<Program, BuildError> {
    let database = DatabaseId::MAIN;
    let mut program = ProgramBuilder::new(TextEncoding::Utf8);
    program.use_database(DatabaseUse { database, write: None, schema_cookie: Some(schema_cookie) });

    let main = program.routine("main", 0);
    let mut routine = program.write_routine(main);
    let (a, two) = (routine.register(), routine.register());
    let cursor = routine.table_cursor(TableSource::Stored { database, root: Root::Page(root) }, 1);
    let (each_row, next_row, end) = (routine.label(), routine.label(), routine.label());

    routine.push(Instruction::Load { value: Value::Integer(2), into: two.into() });
    routine.push(Instruction::Rewind { cursor: cursor.into(), direction: Direction::Forwards, if_empty: end });
    routine.place(each_row);
    routine.push(Instruction::Column { cursor: cursor.into(), column: 0, missing: Value::Null, into: a });
    let not_above = RegisterComparison {
        comparison: Comparison::LessOrEqual,
        affinity: Affinity::Numeric,
        left: a,
        right: two,
        order: routine.value_order(Collation::Binary),
    };
    let condition = Condition::Compares { compared: not_above, if_null: true };
    routine.push(Instruction::JumpIf { condition, to: next_row });
    routine.push(Instruction::EmitRow { values: a.into() });
    routine.place(next_row);
    let (cursor, direction, counted_as) = (cursor.into(), Direction::Forwards, Some(CountedStep::FullScan));
    routine.push(Instruction::Step { cursor, direction, to: each_row, counted_as });
    routine.place(end);
    routine.push(Instruction::Halt);
    program.define(routine);
    program.build()
}

fn first_values(machine: &mut Machine, program: Program) -> Result<Vec<Value>, VmError> {
    let statement = machine.prepare(Arc::new(program));
    let mut values = Vec::new();
    while machine.step(statement)? == Step::Row {
        let value = machine.row(statement).and_then(|row| row.get(0));
        values.extend(value.map(|value| value.to_value()));
    }
    machine.finalize(statement)?;
    Ok(values)
}

let program = rows_above_two(root, schema_cookie).unwrap();
for line in program.explain() {
    println!("{}", line);
}
let mut machine = Machine::new(vfs, btree, MachineSettings::default());
println!("{:?}", first_values(&mut machine, program));
```

## API

Values. A value is the `Value` or `ValueRef` of `sqlite_format`; every call takes the encoding of its texts:

- `Affinity` with `apply_affinity`, what a column does to a value, and `cast`, what `CAST` does. `StrictType::take`
  is the check of a column of a `STRICT` table, and `StrictType::stored_types` the types that its records hold.
  `ValueType::of` is `typeof`, and `ValueType::name` the word that it answers.
- `integer_of`, `real_of`, `number_of`, `text_of`, and `truth_of` read a value as another type without a change of it,
  and `whole_number_of` reads a text as a number where it is one as a whole. `Number::into_value` makes a value of what
  `number_of` answers.
- `UnaryOperator::apply` and `BinaryOperator::apply`: the operators of SQL but for the comparisons, with integers that
  overflow to reals and with the three-valued logic. `ValueTooLong` is the one way they fail.
- `Comparison` and `ValueOrder::new(collation, encoding)`: `holds` is a comparison of SQL under an affinity, `None` for
  NULL, and `compare` the order `ORDER BY` has.
- `parse_real` and `parse_integer` read the start of a text as SQLite does and say how much of it they took;
  `real_text` is the text of a real, and `RealDigits` its digits, for `printf` and `round`.

Programs:

- `ProgramBuilder` names the routines of a program, the first one being the one a statement runs and no routine
  invokes, and the databases it uses, each with the `WriteIntent` of `sqlite_pager` if it writes it. `write_routine`
  gives a `RoutineBuilder`, which gives out registers, cursors, labels, and the rest a routine has, and takes each
  `Instruction`. `define` takes the routine back.
- `index_cursor` takes the key of a stored index as an `IndexColumn` each: how it orders, and whether it is computed, an
  expression or a virtual column. `filling_cursor` is one for entries that come in the order of the index, as out of a
  sorter, whose pages it leaves full.
- `value_order` and `key_order` of a `RoutineBuilder` declare how a comparison and a key in registers compare. Each
  order is in the encoding of the program.
- `build` checks the whole program: `BuildError` names the routine, the instruction, and the `BuildFault`. No operand
  of a `Program` is out of place, whatever the database holds.
- Every label a routine gave out has to be placed, also one no jump takes, and an instruction has to follow it. The last
  instruction of a routine is one that nothing follows: `Jump`, `EndCoroutine`, `Ignore`, `Fail`, or `Halt`.
- An `Instruction` has a field for each operand, and its comment names the opcode of SQLite it does the work of.
- `Program::explain` gives an `ExplainLine` for each instruction, whose `Display` is a line for EXPLAIN.
  It makes each when it is asked for, since all of them can take far more memory than the program.
- `Program::instruction_count` tells how many instructions a program has, and `Program::byte_count` about how many bytes
  it takes with what it owns, for whoever keeps programs.

The machine:

- `Machine::new(vfs, main, MachineSettings)` is a connection to one database, given as a `Btree`. `attach` adds another
  and gives its `DatabaseId`, `attach_copy` adds the one that `VACUUM` fills under an id that the caller names, and
  `detach` gives either back, also beside a statement or a transaction that does not reach it.
  `DatabaseId::TEMPORARY` is there from the start. `DatabaseId::is_attached` tells the others from that and
  `DatabaseId::MAIN`.
- `prepare` takes a program and gives a `StatementId`, for `bind`, `step`, and `row`: `Step::Row` for each row, then
  `Step::Done`, and the step after it begins anew. `bind_all` gives the parameters their values in one call. `reset`
  ends a run early, and `finalize` forgets the statement. Several statements can step in turns. `run_each` runs one to
  its end at once, hands out each row, and forgets it.
- A program that never ends is stopped by `set_progress_hook`, which asks after each so many instructions whether to go
  on, or by `MachineSettings::instruction_limit`, past which a run is `VmError::TooManyInstructions`.
  `hasten_progress_hook` has the hook asked before the next instruction.
- `set_update_hook` tells of each change of a row as a `RowChange` with its `DatabaseId`, `set_commit_hook` asks before
  a commit, and `set_rollback_hook` tells of a rollback. These three and `set_progress_hook` take their closure boxed in
  an `Option`, and `None` takes the hook away.
- `counters` holds `changes()`, `total_changes()`, and `last_insert_rowid()`, of which `set_last_insert_rowid` sets the
  last one and `reset_counters` all of them to 0, and `statement_counters` what the runs of one statement did, as
  `StatementCounters`, which `take_statement_counters` begins anew. `is_in_transaction` answers whether a transaction
  begun by hand is open, and `is_statement_running` whether a statement stands between its beginning and its end.
  `set_defer_foreign_keys` is the pragma of that name, which `defers_foreign_keys` reads.
- `open_blob` holds a text or a blob of a row open as a statement, for `blob_length`, `read_blob`, `write_blob`, and
  `finalize`. Its program finds the value by `Instruction::LocateValue`.
- `take_changed_schemas` names the databases whose schema has to be read anew, for whoever keeps the schemas, and
  `take_edited_schemas` those of which a statement wrote rows of the schema that a connection does not hear of.
- `change_settings` changes the `MachineSettings` from the next instruction on. A sorter that is open keeps its own.
- `MachineSettings` holds the bounds of the machine: `temporary_limit_bytes`, `row_set_limit`, and
  `bloom_filter_limit_bytes` for what a statement keeps aside, `length_limit`, `depth_limit`, and `instruction_limit`.
  `temporary_storage`, a `TemporaryStorage`, says whether temporary files lie in files or in memory, and
  `drop_temporary` closes the temporary database, so that the next one follows a change of it. `has_temporary` tells
  whether it is open, as `HostStatement::has_temporary` does within a statement. With `is_query_only` each statement
  that would write fails.
- `VmError::code` gives the extended result code of SQLite, such as 2067 for `UNIQUE`, and `ResultCode::primary` the one
  of its whole family, 19 there. `VmError::needs_log_rights` tells a write-ahead log that the program may not have from
  a missing file, which can have the same code, and `VmError::needs_journal_rights` a journal that it may not create.
  The error itself says what the machine met and names nothing of the database: `failure` gives the `CallError` with
  which the last call failed, whose `message` is the text of SQLite for the person who wrote the statement, and whose
  `broken_constraint` names the table, the columns, and the index or the CHECK as values. It stays until the next step
  or reset.

A database as a whole, for what no program can say:

- `with_trees(database, job)` lends the `Btree` of a database that nobody uses to a closure, for a change of the journal
  mode into or out of a log.
- `checkpoint(database, mode)` copies the log of a database into it, which no open transaction may have used.
- `reader(database)` gives a `DatabaseReader` with `page_count` and `read_page`, also while statements run and within a
  transaction. All pages in their order are the database as a file. `is_written` says whether the machine writes the
  database at the moment, and `has_changes` whether the open transaction has changed a page. `form` is the
  `NewDatabase` that would make another database of the same form. A number of a database, such as the version of its
  data, a program reads by `Instruction::ReadDatabase`.
- `read_apart(job)` lets a closure run programs that read for the connection itself, such as the ones that fetch a
  schema. A database that was in no transaction before is in none behind it, also within one begun by hand.
- `copy_pages(database, copy, source, pages)` is a step of a backup into a database that nobody uses, out of the
  `DatabaseReader` of another machine. `PageCopy` and `CopyProgress` are those of `sqlite_pager`.
- `replace_with_copy(database, copy)` puts the pages of the database that `attach_copy` added in place of the old ones,
  within the transaction, for a `VACUUM` without INTO.
- `pager_settings` and `change_pager_settings` read and change the `PagerSettings` of a database at any time, and
  `set_waiting` says how each database waits for a lock, also one that is attached later. `set_secure_delete` and
  `change_new_database` are those of the `Btree`, at any time too. `set_open_encodings(encoding)` sets the encoding of
  every database whose encoding is open. `known_geometry` tells the size of the pages without a look at the file, as
  `HostStatement::known_geometry` does within a statement, `release_memory` gives the memory of every cache back, and
  `cache_counters` tells what all of them did and hold, as the `CacheCounters` of `sqlite_pager`.

Functions, which are closures that the caller hands to the builder with their name in SQL, by `scalar_call` and
`accumulator`: a `ScalarFunction` gives a value, an `AggregateFunction` an `Accumulator`, and a `WindowFunction` a
`WindowAccumulator`, which can take a row out again. Each call gets a `FunctionCall`: the arguments, the collation, and
a `FunctionContext` with the clock, random bytes, the counters, the limit on the length of a value, and the memory of
the statement; an accumulator gives its value for the context alone. A function fails with a `CallError`, as a virtual
table does: the `VmError` that ends the statement, and the text for the person who wrote it, by `CallError::new` or
`CallError::failed`. `CallError::with_constraint` takes the constraint that a row breaks in place of the text. One
without a text, such as one that `?` makes of another error, gets that of SQLite for the error, which
`CallError::message` gives. The text can name what the arguments hold, so `Display` and `Debug` print the `VmError`
alone.

Virtual tables, with the traits of the [C interface](https://sqlite.org/vtab.html):

- `Module` makes tables. `connect` gives a `ConnectedTable`: the `Table`, and a `TableDeclaration` with its columns, the
  hidden ones among them, and its primary key, a `KeyDeclaration`, which stands beside the rowid or in place of it. A
  module with fixed columns builds it of a `ColumnDeclaration` each. One whose columns come of the arguments of the table
  writes a CREATE TABLE of them and has `HostStatement::read_declaration` read it, as `sqlite3_declare_vtab` does.
  `creation` says whether `CREATE VIRTUAL TABLE` can make one, and so whether the module has an eponymous table: `Never`
  and `Connects` have one, `Creates` with its `TableCreator` has none. A table-valued function is an eponymous table whose
  arguments are the hidden columns. A constructor that fails without a text gives `vtable constructor failed: ` with the
  name of the table, and one that hands on the failure of a program it ran keeps the text of that.
- `Table` answers the plan for a question, opens a `TableScan` for each cursor, and gives its `TableWriter` and its own
  form of a function, a `HostedFunction`, as `match` of FTS5 is one, where it has them. `rename`, `destroy`, and
  `check_integrity` do nothing unless a table that keeps something in the database says what. `keeps_shadow` says which
  of the tables that `Module::is_shadow_name` takes for shadow tables `rename` takes along: all, unless a table says
  otherwise. A module of SQLite calls `refuse_own_name` as `rename` begins, since the first statement there still finds
  the old name of the table; any other one can go without it.
- `TableWriter::update` is one change of a row under a `ConflictResolution`. The other methods are the points of the
  transaction and its savepoints, for a table that keeps rows in memory.
- A module can stand around another one and change what passes between that and the machine, as a layer that turns texts
  into another encoding does. `ConnectedTable::into_parts` gives the table that the inner one made, and `Row::new` makes
  the row of a `HostStatement` of its own. The layer hands a `FunctionCall` or a `ConstructorCall` on as a copy, and a
  `FilterCall` as what `FilterCall::reborrow` lends, since it is no `Copy`: it borrows its `lists`, a `ListSource` that
  the layer puts its own around. It sets the fields that differ in each, so a field of a later version goes with it.
  ["Types that can grow"](../sqlite/README.md#types-that-can-grow) of `sqlite` says which types these are.
- `VirtualTable::new(module, database, name, arguments)` is the handle of one table, and `VirtualTable::eponymous` that
  of an eponymous one. The planner asks it for the `declaration`, for `find_function`, and for `best_index`, which holds
  the answer of the module against the `IndexQuestion` and gives a `CheckedPlan`. The machine never asks for a plan.
- `RoutineBuilder::virtual_table` takes the handle into a program, `virtual_cursor` gives a cursor over it, and
  `hosted_call` declares a call of its function, with the name that EXPLAIN shows. It also takes a function of SQL that
  runs programs within the statement, as `rtreecheck` does. The instructions are those that begin with `Virtual`.

Sorting: `Sorter::new(vfs, order: KeyOrder, SorterSettings)`, then `insert` for each record, `sort`, and `next` with
`record`. It is stable. Past `SorterSettings::memory_limit` it writes sorted runs to one temporary file.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these. `Number`, `RealText`, `SubtypedValue`,
`Instruction`, `IndexQuestion`, `IndexConstraint`, `IndexPlan`, `CheckedPlan`, and `PlanAnswer` hold an `f64`, so they
have the loose `PartialEq` alone. `ValueOrder`, `IndexSource`, `IndexColumn`, `AccumulatorFunction`, `Program`,
`ProgramBuilder`, `RoutineBuilder`, `StatementMemory`, `FunctionContext`, `FunctionCall`, `Sorter`, `Machine`,
`DatabaseReader`, and `Row` hold a collation, a function, an open file, or values lent by the machine, so they have no
comparison. Nor have `Creation`, `ConnectedTable`, `VirtualTable`, `TableChange`, `FilterCall`, `ValueList`, and
`TableOverload`, which hold a part of a module or what the machine lends to one.

## What a program can rest on

- A program is built for one text encoding, that of every database it names. Until a program writes
  `HeaderField::TextEncoding` to a database, its encoding is open and stands in no header: there it is the one of
  `Btree::new_database`, which `Machine::set_open_encodings` changes. A database that is open too gets the encoding of
  the main one with the first program over that.
- A handle belongs to the `RoutineBuilder` that gave it out, and `build` refuses it in what another one of the program
  wrote, also for the same routine. The highest rowid of `AUTOINCREMENT` alone is a register of the main routine that a
  trigger reaches too: `ChooseRowid` and `RaiseTo` take it.
- `build` does not always see a handle of another program. It holds numbers alone, so where its builder has the same
  number there and its place exists here, it names what stands at that place. So use a handle in its own program only.
- The machine picks the record format: `MakeRecord` names none. A new database has the schema format 0, so the program
  of its first table writes `HeaderField::SchemaFormat` before it makes a record, and `HeaderField::TextEncoding` with
  it.
- Conflict clauses: `Abort`, `Fail`, and `Rollback` belong to a `Fail`. `IGNORE` and `REPLACE` are jumps and deletes the
  program writes out itself, as in SQLite.
- `DeleteKey` finds the entry of a row also where a computed column has another value in it than the row gives now, by
  the other columns and the rowid behind them. So its key has a value for each column of such an index, and `build`
  refuses a shorter one. This ends after the first 64 columns of the key, as the mask of SQLite does: a computed column
  behind them counts as a stored one, for `build` too. `build` does not see a computed column that is declared as a
  stored one: there such an entry is `VmError::MissingKey`, as one that is not there.
- A UNIQUE index whose key is known to be never NULL, `Uniqueness::has_no_nulls` of `sqlite_schema`, is declared without
  a computed column, also over an expression or a virtual column, and its `DeleteKey` has the columns of the key without
  the rowid. That gives the answers of SQLite, whose `OP_IdxDelete` has the same key there: an entry under another value
  than the row gives now is `VmError::MissingKey`, and where another row has its entry under that value, that one goes.
- `DeleteKey` with `may_be_missing` passes over a missing entry. A program sets it under `PRAGMA writable_schema`
  without the defensive mode, by which SQLite takes out a row whose index is damaged. An entry that is damaged itself is
  an error all the same.
- `PinCursor` holds a cursor on its entry while triggers run, as an UPDATE does that replaces a row. A change of its
  tree through another cursor, one of another statement among them, is `VmError::TreePinned` until `UnpinCursor`. A
  cursor that closes, as each does once its statement ends or fails, lets go of its tree.
- `ClearTree` empties a stored tree by its root and opens no cursor. `Clear` empties the tree of a cursor, such as an
  ephemeral one. Each change of a database looks at every cursor that is open on it, so a program that clears many
  stored trees does it by `ClearTree`. On an empty tree it changes nothing, where SQLite writes the root anew.
- `StoreAsInteger` marks a real in a register as one that a record holds as an integer where it can, as SQLite keeps
  the value of a column of the type REAL for RETURNING. Only a record, a function that hands on its argument, and
  `SubtypedValue::is_stored_as_integer` see the mark: the value stays a real for `typeof`, a comparison, and a text.
  Whatever computes a value gives one without it.
- A `BrokenConstraint` holds what the program was given of the schema, in a `Failure::Constraint` or by the names in a
  `StrictColumn`, and the machine adds nothing of a row to it. The type of a value that a STRICT column refuses stands
  in the message alone. A program names a table and its columns once for each constraint, which counts in the bytes of
  the program.
- `Failure::Restrict` is a foreign key kept by RESTRICT, which SQLite carries out as a `RAISE`, so its code is that of
  `Failure::Raise`. The kind of its error tells the two apart, and `Failure::ForeignKey` is a key that points nowhere.
- `Failure::Unspecified` is the bare `SQLITE_CONSTRAINT`, with which `ALTER TABLE` ends where a row breaks the
  constraint it adds.
- `Failure::Damage` is for a program that finds damage by what it reads, as an upsert does whose index names no row. The
  transaction goes on behind it, unlike behind damage that the machine meets. For a statement around this one, to which
  a function or a virtual table hands the failure on, it is damage like any other.
- A subroutine, a coroutine, a row set, a Bloom filter, an accumulator, and an ephemeral tree are declarations of a
  routine, not values in a register. Each call of the routine has its own.
- `InsertRow` and `Delete` tell the update hook of their row where they have a `RowReport`, the name of the table and
  the kind of the change. So the program says which changes a hook hears of: SQLite leaves out a table without rowid, an
  internal one such as `sqlite_sequence`, a row that goes for `REPLACE`, and the old row of an `UPDATE`, whose new row
  is the one it reports. `ClearTree` reports nothing, nor does SQLite for a `DELETE` that empties a table at once.
  `build` refuses a report on the row of an ephemeral table or on an index.
- `Step` says by `counted_as` that no condition narrows its loop, or that it fills an index for this statement alone.
  Only the `StatementCounters` go by it.
- `RewindSorted` is a `Rewind` forwards that the `StatementCounters` take for a sort, as they do a `Sort`. A program
  reads with it what it put into an ephemeral index to have rows in order, such as the first ones for a `LIMIT`.
- A Bloom filter knows a text by its bytes. So a program puts one only before a search whose texts compare by the
  collation `BINARY`: under another one, `JumpIfNotInFilter` would lose rows. `build` does not see this.

## What a caller of the machine can rest on

- Without a transaction begun by hand, the last statement that writes commits as it ends.
- A program names each database it uses with the schema cookie it was built for. Another cookie there is
  `VmError::SchemaChanged` before the first instruction, and the planner builds the statement anew.
- The cookie is no proof that a schema is the one that was read: a change that is undone takes it back, and the next
  change gives the same number to another schema. So whoever keeps the schemas calls `Machine::take_changed_schemas`
  behind each statement, also behind one that failed, and reads those it names before it plans the next one. They are:
  - each database whose schema table a program changed that writes a schema cookie, and each one whose cookie it wrote.
    An `ALTER TABLE` renames in the temporary schema too, whose cookie stays;
  - the same ones once more where a statement that fails undoes such a change of its own, and where the transaction made
    one and a rollback or a `ROLLBACK TO` follows;
  - each database of the program that connected a virtual table, where that is undone: the schema holds a handle then
    that has ended;
  - the database for whose cookie a program was refused, since another connection changed its schema.

  A program that changes the rows of a schema and writes no cookie counts as little as an `UPDATE sqlite_schema` does in
  SQLite, which goes on with the schema it read. Only what undoes such a change counts, since the schema may have been
  read in between.
- A schema that the `SqlCompiler` read within the statement, by `Instruction::ReadSchema`, is not among them: the
  compiler has it already. It is once a later change follows, or the change that was read is undone.
- `ReadSchema` stands behind the last row and the cookie of a change. A schema that the compiler cannot read, or that is
  past its limits, is the failure of the statement, which undoes the change as after any other failure. So no statement
  leaves a schema behind that its connection cannot read. In a machine without a compiler the instruction does nothing,
  and `take_changed_schemas` names the database.
- `attach` takes a database of any text encoding. A program over one whose encoding is not its own is
  `VmError::EncodingDiffers`, as SQLite refuses to attach it, whatever its schema cookie is. The main database gives a
  connection its encoding, so there another cookie counts first.
- No later `attach` gives an id again. A copy takes the id that its program names, which can be that of a database that
  `detach` gave back. So while a copy is attached, step no statement but those of the `VACUUM`.
- The transaction holds the source of a copy: a program that writes the source begins it, such as one of
  `Instruction::Transaction` with `WriteIntent::Exclusive`. The program that copies only reads the source, so its
  records have the format of the copy.
- One transaction holds the lock of each database that its programs name to write, and changes one durable database, and
  the temporary one beside it. The first change of a second durable one is `VmError::SeveralDatabasesChanged` before it
  happens, because a commit of two needs a super-journal, which `sqlite_pager` does not write. What a savepoint takes
  back was no change. `VirtualUpdate`, `VirtualCreate`, `VirtualDestroy`, and `VirtualRename` name the database of their
  table, which counts as changed before the module hears of them, whatever that writes. It counts as before where a
  table with constraint support refuses a row for a broken constraint before it changed anything. The machine knows of
  what the programs of the table change, and `HostStatement::note_held_change` tells it of what the table holds back. A
  database of `attach_copy` does not count here, and is committed first: until the commit of the one it was copied from,
  nobody misses it.
- A commit writes the durable database that changed first, then the durable ones of which it holds the lock alone, then
  the temporary one. The first durable one decides: where it fails, everything is still open. One behind it can have a
  page to write that is no change, such as the first one of an empty file. Where that fails, by a reader in the way or by
  its file, that database is rolled back alone, the other statements over it end as below, and the commit stands. Where
  the temporary one fails, the answer is `VmError::TemporaryLost`: the durable changes stay, and those of the temporary
  database are gone.
- A rollback of the whole transaction ends every other running statement that used what it undid, or that violated or
  mended a key which waits for the end of the transaction, since the rollback forgets that. The next step of such a
  statement is `VmError::AbortedByRollback`, once. `ROLLBACK TO` does so to each one that writes or changed such a key,
  and to those over a database whose schema the transaction changed.
- A transaction that met damage takes no change and no commit any more, only its rollback.
- A statement that fails under autocommit as the last one that writes, while others read, is undone to its savepoint,
  and the rest of the transaction, which is empty then, is committed. SQLite rolls back there. `Btree::rollback` takes
  the place of every cursor, so the statements that read would end. Only where one of these counted a violated key
  before, the transaction is rolled back here too.
- A full disk and a value that is too long undo the statement alone where SQLite keeps a journal of it, and else the
  whole transaction, also one begun by hand. Only a long value under a statement that just reads costs nothing. SQLite
  keeps a journal of a program that can write several rows and can fail by itself. The first is what
  `ProgramBuilder::set_writes_several_rows` says. A program that says nothing counts as such a one, so its writer says
  `false` for one row. The second `build` reads off the instructions of every routine, such as a `Fail` that aborts or a
  function, and off their calls: a routine that calls itself can come to the limit of nested ones.
  `ProgramBuilder::allow_abort` says it where no instruction shows it, such as for the violation of a foreign key that
  no action mends.
- `COMMIT` that finds another program in its way is `VmError::Btree` with `PagerError::Busy` and leaves the transaction
  open. The next step tries again. Where the flag of `Waiting` ends that wait, it is `VmError::Interrupted`, and the
  transaction is rolled back, as after any other interrupted write.
- A commit that fails on the file system may stand all the same, as in SQLite: the answer is that fault, and the next
  statement finds all changes of the transaction or none.
- A database in WAL mode runs every program as another one does, and others use it meanwhile, as the README of
  [`rattlebell__sqlite_pager`](../sqlite_pager/README.md) says. A statement that would write in a transaction that began
  before the last commit of another one is `VmError::Btree` with `PagerError::Stale`, and no wait helps: end the
  transaction and begin again. No instruction changes the mode or copies the log: `Btree::convert_to` and
  `Btree::checkpoint` do, in a job of `Machine::with_trees`.

## Hooks, counters, and what stops a run

- **A hook runs in the middle of a call and gets no machine**, so it cannot change anything under the statement. It is a
  closure that is `Send`, and one of a kind at a time.
- **The update hook** hears of a change right behind it, before anybody knows whether the statement ends well. What is
  undone later was told all the same. A row that another cursor had taken out before is told to nobody.
- **The commit hook** is asked once for each transaction that writes a database, also the temporary one alone and also
  one that changed nothing in the end, but not for that of a `VACUUM`, which has a copy attached. Everything else
  that could keep the commit back comes before: violated keys, the `sync` of virtual tables, and the lock of another
  program, which is taken before the question. So with a hook a commit that has nothing to write can meet
  `PagerError::Busy`. A yes rolls the transaction back, and the statement is `VmError::Constraint` with
  `ConstraintKind::CommitHook`, code 531. Behind a no only a fault of the file system can keep the commit back.
- **The rollback hook** hears of each rollback of a whole transaction that was begun by hand or wrote: by `ROLLBACK`, by
  a failure, and by a yes of the commit hook. A statement under autocommit that fails and is undone is such a one.
  `ROLLBACK TO`, the undo of one statement within a transaction, the drop of the machine, and `VmError::TemporaryLost`,
  behind which the durable changes stay, are none.
- **The progress hook** is asked by one rule, whatever takes the time. Work counts in instructions, and before work that
  goes past the interval the hook is asked and the count begins anew. A walk over a whole tree, by `Count`, `ClearTree`,
  `Clear`, `DropTree`, `CheckIntegrity`, and the end of a call with ephemeral trees, counts each hundred pages as a
  hundred instructions, `replace_with_copy` each thousand as a thousand, and the merge of a sorter that has more runs
  than one merge takes each record as one. A `Sorter` that a virtual table sorts by itself asks nobody. Neither does a
  statement that begins or ends a transaction or a savepoint, nor what virtual tables run within it, such as to write
  what they kept until then, so that a yes keeps no transaction from its end.
- **An interrupt**, which is a yes of that hook, the flag of `Waiting` that ends the wait for a lock, or
  `TooManyInstructions`, undoes the statement where it only reads, and otherwise the whole transaction, also one begun
  by hand and also where the statement had not begun yet. All of them have the code 9 of SQLite.
- **The instruction limit** holds for each run of a statement from its first step to its end or its `reset`. What
  virtual tables run within it counts for it. It is independent of the progress hook, and a walk counts as one
  instruction here.
- **`StatementCounters`** go on over all runs of a statement until `finalize`, and leave out what virtual tables ran
  within it. Of the counters of `sqlite3_stmt_status` two are not there: `REPREPARE`, since a statement here has one
  program for good, and `MEMUSED`. The number of instructions is not that of SQLite, whose programs are others.

## A value that stays open

- **`open_blob` is a statement that stands on its row** until `finalize`, with all that this means for a transaction:
  under autocommit what it wrote is durable then, and while it stands there a `COMMIT` finds a statement that writes. It
  reads the header of the record and nothing of the content.
- **A value keeps its length.** `write_blob` writes over the bytes where they stand. No index, no constraint, no
  counter, and no hook hears of it, so whoever builds the program refuses a column that an index or a key has, and a
  table without rowid. A value whose program does not write the database is `PagerError::ReadOnly` and stays open.
- **A read costs the pages of its part**, and the first way there those before it, since each names the next. The value
  knows the pages that it came by, until another change of its table. A write costs the same and leaves them known.
- **Other statements may change the table.** A change of the row itself ends the value, and the next call is
  `VmError::Aborted`, code 4: a row put in its place, whichever column is another one, a `DELETE`, or a table that is
  emptied, also where the statement undoes that again. A change of other rows does not, nor does a write through another
  open value. What was written before stays with the transaction.
- **A rollback ends the value**, and so does a `ROLLBACK TO` in every database that the transaction writes, also where
  the value was opened to read alone. The next call is `VmError::AbortedByRollback`, code 516, but `VmError::Aborted`
  behind a `ROLLBACK TO` for a value that is only read. SQLite lets such a one go on behind both, over the row as it was
  before, unless the schema changed. Where a statement alone is undone, only its own changes of the row end the value.
- **Bytes that the value does not have** are `VmError::PastValue`, and the value stays open. After a fault it is closed,
  and what becomes of the transaction is that of a step that fails with it.

## A database as a whole

- **A database is unused** when no transaction was begun by hand, no running statement names it, no virtual table takes
  part in a transaction, and nothing in it waits for the commit of a statement that still writes elsewhere. `with_trees`
  and each step of `copy_pages` need that, else they are `VmError::DatabaseInUse`.
- **A job of `with_trees`** finds no transaction open. One that it leaves open is rolled back, and the progress hook
  does not reach into it. So a checkpoint goes to its end, as a commit and a rollback do; the flag of `Waiting` ends
  only its wait for a lock.
- **Between two steps of a backup** its database is locked against every other program and holds a part of either
  database. Nobody sees or commits that: whatever uses the database next rolls it back first, be it a program, a reader,
  a job, a `detach`, or another copy. The backup then begins anew with its next step. Its write is no part of the
  transaction of the machine, so statements over other databases commit and roll back beside it. Only a change of the
  settings of the pager leaves the half copy as it is.
- **A backup goes on** after a lock of another program and after a fault of its source. After a fault of the database
  it writes, that is rolled back at once and the next step begins anew. Behind the last step a further call copies once
  more. Whoever gives a backup up in the middle ends it by a job that does nothing.
- **A reader sees what its machine has not committed yet**, and so does a backup out of it. `sqlite3_backup_step`
  refuses a source that writes, which is up to the caller here: `DatabaseReader::is_written` says so, also of a
  statement under autocommit that stands on a row, of which `Machine::is_in_transaction` knows nothing.
- **`replace_with_copy` needs a transaction begun by hand that writes the database**, without a savepoint, a virtual
  table, or a running statement over either of the two. Any failure behind these checks rolls the whole transaction
  back, since half of the pages may be there, and so does a yes of the progress hook. The `COMMIT` stays with the
  caller.
- **The schema counts as changed** for `take_changed_schemas` behind the last step of a backup and behind
  `replace_with_copy`, and once more where the transaction of the latter is undone. The copy brings the header of its
  source along, but the schema cookie goes on from the one the database had, by which other programs notice.
- **The temporary database** is opened by the first of these calls that names it. It takes the encoding of the main
  database, or that of each program over it until one writes its `HeaderField::TextEncoding`, and keeps the settings and
  the form that a call gave it until `drop_temporary`.

## What is temporary

Ephemeral trees, the temporary database with its journal, and sorters write to unnamed files, which nobody else sees.
A database file from anybody can hold a view or a trigger that fills them without an end, so they have one bound.

- **The bound** is `MachineSettings::temporary_limit_bytes`, for all these files of a machine together, on disk or in
  memory. A write that would grow a file past it fails before it is made, as on a full disk: the code is 13 and the
  message `database or disk is full`. A file that closes gives its bytes back, and so does one that is cut.
- **What a full bound undoes** is the statement alone where a full disk undoes no more, and an ephemeral tree or a
  sorter met the bound. In every other case it is the whole transaction, also one begun by hand, and also where the
  statement only reads, such as a `SELECT` with a large `ORDER BY`. The temporary database always loses its
  whole transaction, since its pager takes nothing but a rollback after a failed write. Where it is met at the commit,
  behind that of a durable database, the answer is `VmError::TemporaryLost`.
- **What does not count** is what never reaches a file: the pages in the cache of an ephemeral tree and of the
  temporary database, the first 64 KiB of each of its journals, and the records of a sorter below its memory limit.
- **`TemporaryStorage`** holds for each file that is opened after its change. In `Memory` one file holds at most 2 GiB,
  whatever the bound is, so a machine that keeps its files there needs a bound that its memory can bear.
- **`drop_temporary`** needs the temporary database unused, as `with_trees` does, and is nothing where none is open. The
  schema counts as changed for `take_changed_schemas`. Finalize each statement over the old database: the schema cookie
  begins anew, so the machine cannot tell that such a statement is out of date.
- **A set of rowids** past `row_set_limit` ends its statement with `VmError::OutOfMemory`, the code 7, which undoes what
  a full bound of a sorter does. A Bloom filter past `bloom_filter_limit_bytes` is left out, which costs time alone.
  Each bound is for one set and one filter.

## Tables that keep their data in the database

FTS5 and the R-tree keep what they hold in tables of the same database, their shadow tables. A module reads and writes
such tables by programs it runs within the statement that called it, through the `HostStatement` each call gets. That is
what `sqlite3_step` within `xUpdate` is in SQLite. There is no other way to the trees, and no second machine on them.

- **A nested program is a statement like any other**, with `prepare`, `step`, `row`, and `finalize`, or for the whole run
  at once `run_each`, which hands out each row, and `run_to_end`, which gathers them. It sees the changes of the
  statement, and its own are undone and committed with that, never by themselves.
- **It comes from SQL or from a builder.** `prepare_sql` takes the text of a statement and has the `SqlCompiler` of the
  machine make the program, which the connection sets by `Machine::set_sql_compiler`. This package knows no SQL, so it
  only declares that port, and without a compiler the call is `VmError::NoSqlCompiler`. The compiler gets a
  `HostStatement` of its own over the same statement, so it reads the schema as it stands within that. `prepare` takes a
  finished program.
- **A module says what its SQL may use**, by the `TextSettings` of `prepare_sql`. A file that somebody wrote to can have
  a virtual table or a view under the name of a shadow table, and a statement over that runs another module, or the same
  one again, until "Bounds" below ends it. `allows_virtual_tables` says whether a text may do so. `is_from_schema` holds
  a text to the trust of a view, which it needs where the arguments of a table go into it.
- **It belongs to the call that prepared it** and ends with that call. One prepared by `Table::open` or by a call of the
  `TableScan` ends with the scan. The module holds a `StatementId` and the machine the run, so nothing the module keeps
  can hold a cursor over a rollback.
- **A nested program that fails** undoes its own changes alone, and the module may go on. The statement ends all the
  same, whatever the module answers, after a failure that ends the transaction, after an interrupt, and where the
  nested program had given out a row before it failed. It is undone then, also after a nested `ConflictClause::Fail`.
  Neither is undone where it has no savepoint, as "A change of one row that fails" says below.
- **A statement that only reads** becomes one that writes as soon as a nested program writes, so its failure undoes what
  that wrote. While it stands on a row, it is then in the way of a `COMMIT` and of a new savepoint of SQL, which are
  `VmError::WritersRunning`. SQLite lets that commit through.
- **The counters** move as in SQLite. A nested program shows its own `changes()` as it ends, adds them to
  `total_changes()`, and its inserts move `last_insert_rowid()`. A module puts the last back by
  `set_last_insert_rowid`. Where a table writes out what it holds before a statement that only reads, `changes()` stays
  that of the statement before.
- **A schema that changes within the statement.** The statement changes it, and so do the nested programs of `create`,
  `rename`, and `destroy`. Before the machine asks the compiler for the next program, it names it the databases whose
  schema changed since, or where a change was undone, by `SqlCompiler::forget_schemas`. The others are as they were, or
  the compiler read them by a `ReadSchema`, so a program over one database needs no lock on another one.
- **A change of a schema counts once the statement is through with it**: as it writes a schema cookie, before a
  `VirtualCreate`, a `VirtualRename`, or a `VirtualDestroy`, whose modules run statements over the new schema, and as it
  ends. Until then the rows need not make a schema. `CREATE TABLE … AS SELECT` reserves the row of its table before it
  runs the query, and `CREATE INDEX` writes the row of the index before its entries. A nested program in between goes by
  the schema from before, as in SQLite, also behind a nested one that failed. So a program writes the cookie behind the
  last row and the last entry. Only where a nested program changes the same schema in between, or undoes such a change,
  is that read as it is then, with the row that is reserved.
- **A nested program that was built before the change** is outdated as its next step begins it, before it did anything,
  and so is one over a virtual table whose handle ended. That of a text is compiled anew, at most 50 times for a step,
  as `sqlite3_step` does. A program from a builder is `VmError::SchemaChanged` there, for its builder to do the same.
- **What the connection reads behind the statement** it hands the compiler itself: a change that
  `Machine::take_changed_schemas` named to it is none that the compiler still hears of.
- **No transaction.** `Instruction::Transaction` in a nested program is `VmError::NestedTransaction`.
- **No drop of a tree but in `destroy`.** A drop can move another tree to the root it frees, and a statement around it
  would go on with the old one. So `Instruction::DropTree` in a nested program is `VmError::Locked` unless every
  statement around it is running a `VirtualDestroy`. Any other statement that runs is in its way too, also one the
  module left on a row, but for one that names no database and no virtual table and has no `Instruction::Transaction`,
  such as a bare `VALUES`.
- **No change of a table under a statement around it.** That goes on with the columns and the indexes it was built for.
  So `Instruction::RequireNoWriter`, with which a `CREATE INDEX` begins, is `VmError::Locked` in a nested program where
  a statement around it writes the table, and `Instruction::RequireNoOther`, which a column that is dropped needs, is
  that always.
- **Hold no lock across a call of the port.** A table is shared, and a program it runs can come back to it.
- **Savepoints.** A table that is written in the transaction hears of each, but for those of the programs that a call of
  it runs, which are over before the call. In the middle of a call it can hear of one: that of a statement around the
  call, which only read before. It does not hear of that of a statement that can call no virtual table. And a statement
  that changes one row of a virtual table and nothing else has none in a transaction begun by hand, as in SQLite: one
  whose program said so by `ProgramBuilder::set_writes_several_rows` and calls no function that can run programs.
- **A change of one row that fails** in such a transaction is therefore not undone by the machine, but for what each
  nested program undoes by itself. The module orders its work so that what it leaves is whole. An interrupt, a full
  disk, and a value that is too long cost the whole transaction there.
- **What a table holds in memory** it writes out in `savepoint`, as FTS5 does, or undoes in `roll_back_to`. One that
  does neither keeps rows of a statement that was undone. The rows of many statements that insert one each stay together
  up to the next savepoint that the table hears of or the commit, also with statements on ordinary tables in between. So
  that a statement that only reads never takes the rows of one before it along, a table that holds some hears
  `savepoint` and `release` before the first call for such a statement. Whoever reads the pages themselves, by
  `Machine::reader`, runs an `Instruction::VirtualSettle` first, by which every such table hears both.
- **Sorting.** `sorter` gives a `Sorter` over the temporary files and the memory limit of the machine. It belongs to the
  module, and no statement ends it.
- **Bounds.** Nested statements go at most 16 deep, by no setting, then `VmError::StatementsTooDeep`, since each one
  takes a part of the stack. SQLite has no such bound. They count for the instruction limit of the statement around them
  and, where that asks the progress hook, for this too. The other limits of the machine hold for each. So a `sync` that
  never ends is stopped by the instruction limit alone.

## What the compiler of a connection has to hold

- **It keeps the handle of a table while the constructor of that runs.** A constructor whose SQL names its own table has
  to meet the same handle, whose `VirtualConnect` fails with `vtable constructor called recursively: ` and the name, as
  `VmError::Locked`. With a new handle the constructor would run again within itself. A handle that `has_ended` gives
  way to a new one.
- **It reads the schemas again that `forget_schemas` names**, whatever their cookies say. `rename` and `destroy` run
  when the statement around has changed rows of the schema and not set the cookie yet.
- **It reads a schema at once in `read_schema`**, by statements within the one that changed it, and answers what is
  wrong with it. `SchemaRowUse` says whether the statement added rows alone or changed some that were there, which matters
  where SQLite turns a setting off as it reads the whole. The statement can be nested in others, whose calls have used a
  part of the stack. A module whose `create` makes tables of its own is called behind the read of the row of its own
  table.
- **It keeps no shadow table from the text**, though the connection is in defensive mode. SQLite does so only while no
  statement runs, `sqlite3ReadOnlyShadowTables` in `build.c`, and a module writes its own within one. Whatever else
  defensive mode refuses stays refused, such as a change of the schema table. A compiler over `sqlite_schema` sets
  `Environment::is_within_statement` for it.
- **It reads the CREATE TABLE of a module in `read_declaration`** without a look at a schema, since nothing in it has to
  be there but the collations. A compiler over `sqlite_schema` hands it to `Environment::read_declaration`.
- **It plans an ALTER TABLE as `PRAGMA legacy_alter_table` has it**, whatever the connection has. `OP_VRename` in
  `vdbe.c` sets that around `xRename`, the one place where a module runs one.
- **It alone holds a text to its `TextSettings`.** The machine does not look at what the program names. A compiler over
  `sqlite_schema` passes both flags on as `Environment::text`.

## What the holder of a virtual table can rest on

- The connection keeps the `Arc<VirtualTable>` of each table, and hands it to whoever names the table in a program. The
  schema keeps the name of the module and its arguments, and a statement bound against it holds the handle.
- A table is connected by a program with `VirtualConnect`, or created by one with `VirtualCreate`. Before that a handle
  has no declaration and no plan, and `build` takes it for these two instructions alone.
- Any holder may ask for `declaration`, `find_function`, `best_index`, and `is_writable`, also while a statement runs.
- A handle belongs to the machine that connected it. On another one it is `VmError::ForeignVirtualTable`.
- A handle ends as its table is dropped or renamed, and as the statement, the savepoint, or the transaction that
  connected or created it is undone. It never comes back, also where the drop is undone. A program over an ended handle
  is `VmError::SchemaChanged`, and whoever builds it anew makes a new handle and connects that. `has_ended` says so. By
  then `Machine::take_changed_schemas` has named the schema that held the handle: a program that drops or renames a
  virtual table writes the cookie of its schema.
- A handle does not hear that its database is detached, or that another connection dropped its table. The connection
  forgets it then, since a table that is created again under its name needs a new one. No name and no argument tells
  such a table from the one before, so a connection that has to read a schema again forgets every handle of it but those
  that `Machine::has_joined` names: these can hold something for the end of the transaction. Where a nested program was
  the first to need the schema, that waits for the end of the statement around it, which can be in the middle of a call
  of a table. A schema that the statement itself changed, as `SqlCompiler::read_schema` reads it, loses no handle but
  those that ended.
- A statement that runs keeps the connection it began with while another one renames the table. To drop a table another
  running statement names is `VmError::Locked`.
- The subtype of an argument reaches `filter` and `update`. It takes the place of `sqlite3_value_pointer`: a function
  puts what it means into the memory of the statement and answers a value that names it, under a subtype, and the module
  looks that up in the same memory, through `HostStatement::context`.

## The memory of a statement

`FunctionContext::with_memory(|state: &mut T| ..)` lends a function a value it keeps from one row to the next, one for
each type `T`, which begins as `T::default()` and goes as the run of the statement ends. It is `sqlite3_set_auxdata`
with a negative argument number, as the cache of the JSON functions uses it. There is no form for one argument, since
only the planner knows which arguments are constant: a function that keeps what it made of an argument compares the
argument itself.

## Assumptions and limits

- A NaN is NULL everywhere, as SQLite stores none.
- `parse_real` takes about the first 19 digits into account, as `sqlite3AtoF`, so the last bit can differ from the
  nearest real, exactly where that of SQLite does.
- The builder refuses a routine with more than 16777216 registers, a cursor over more than 65535 columns, a statement
  with more than 32766 parameters, and a Bloom filter with no byte or more than 10000000. The last two are the limits of
  SQLite.
- A text, a blob, and a record have at most `MachineSettings::length_limit` bytes, and calls of routines nest at most
  `MachineSettings::depth_limit` deep, which takes no stack. The defaults are those of SQLite. `instruction_limit` has
  none.
- `Instruction::Column` reads a record up to the end of its value, and a further column of the row goes on from there.
  So a small column in front of a large one costs none of the pages of that, and one behind it all of them: a table
  whose large values stand last is read the fastest, as in SQLite. A value that has no bytes in the record, which are
  NULL, 0, 1, and an empty text or blob, costs none of them wherever it stands.
- **A damaged record** answers column by column as in SQLite: a fault ends the columns behind it and none before it, the
  reserved types 10 and 11 are NULL, and a header that states a length of 0 has no column. Three things are stricter
  here, since SQLite reads past the fault or past the record there. A record without a byte is an error, where SQLite
  takes the byte behind it for its header. A comparison with a key, which a seek, an index, and a table WITHOUT ROWID
  make, refuses a header that states a length of 0 or more than the record has, and the types 10 and 11, if it comes
  to them. So does a sorter that takes a whole record. All of these are of the code `SQLITE_CORRUPT`.
- A stored record can be longer than `length_limit`, or say so in a damaged file. The machine asks for its length before
  it reads it: a value that is short enough is read alone where it ends behind the limit, and all that needs the whole
  record is `VmError::TooLong`. A seek in an index and the integrity check compare keys within `sqlite_btree`, which
  holds them against the pages of the file and not against `length_limit`.
- A sorter that failed on its temporary file has given up its records: each call answers the same error until `clear`.
- Of the opcodes of SQLite these have no instruction, since the program can do without: `OP_OpenPseudo` (the columns of
  a sorter are read directly), the subtype `MEM_Cleared`, `OP_Expire`, `OP_MaxPgcnt`, the notes of EXPLAIN QUERY PLAN,
  and what only makes a plan faster: `OP_DeferredSeek`, `OP_SeekScan`, `OP_SeekHit`, `OP_IfNoHope`, `OP_RowCell`,
  and the hints of `P5`.
- `LIKE` and `GLOB` are functions and stand with them, in
  [`rattlebell__sqlite_functions`](../sqlite_functions/README.md).
- Not there either: the shared cache of a connection, the hooks before an update and behind a commit to the log, sorter
  threads, `NULLS LAST` as a flag of a key, a conversion of whole texts between encodings, count estimates, `VACUUM` and
  `ATTACH` by SQL, and `OP_JournalMode` and `OP_Checkpoint`, in whose place `Machine::with_trees` stands.

## License

Apache License 2.0, see [LICENSE](LICENSE).
