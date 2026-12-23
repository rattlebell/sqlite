# @rattlebell/sqlite_vm

The program a statement of [SQLite 3](https://sqlite.org/opcode.html) becomes, for Rattle: the values of SQL with their
affinities, conversions, comparisons, and operators, typed instructions with a builder that checks them, the traits of
the functions they call, and a sorter that goes to a temporary file. It parses no SQL, resolves no name, and chooses no
plan: the planner builds programs with the builder. The machine that runs a program is not part of it yet.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

`SELECT a FROM t WHERE a > 2`, for a table whose root is page 2:

```rust
use rattlebell__sqlite_format::{Collation, PageNumber, TextEncoding, Value};
use rattlebell__sqlite_vm::{
    Affinity, BuildError, Comparison, Condition, DatabaseId, DatabaseUse, Direction, Instruction, Program,
    ProgramBuilder, RegisterComparison, Root, TableSource,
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
    routine.push(Instruction::Step { cursor: cursor.into(), direction: Direction::Forwards, to: each_row });
    routine.place(end);
    routine.push(Instruction::Halt);
    program.define(routine);
    program.build()
}

let program = rows_above_two(PageNumber::new(2).unwrap(), 1).unwrap();
for line in program.explain() {
    println!("{}", line);
}
```

## API

Values. A value is the `Value` or `ValueRef` of `sqlite_format`; every call takes the encoding of its texts:

- `Affinity` with `apply_affinity`, what a column does to a value, and `cast`, what `CAST` does. `StrictType::take`
  is the check of a column of a `STRICT` table. `ValueType::of` is `typeof`.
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
- `value_order` and `key_order` of a `RoutineBuilder` declare how a comparison and a key in registers compare. Each
  order is in the encoding of the program.
- `build` checks the whole program: `BuildError` names the routine, the instruction, and the `BuildFault`. No operand
  of a `Program` is out of place, whatever the database holds.
- Every label a routine gave out has to be placed, also one no jump takes, and an instruction has to follow it. The last
  instruction of a routine is one that nothing follows: `Jump`, `EndCoroutine`, `Ignore`, `Fail`, or `Halt`.
- An `Instruction` has a field for each operand, and its comment names the opcode of SQLite it does the work of.
- `Program::explain` gives an `ExplainLine` for each instruction, whose `Display` is a line for EXPLAIN.

Functions, which the caller hands to the builder: `ScalarFunction`, `AggregateFunction` with its `Accumulator`, and
`WindowFunction` with its `WindowAccumulator`, which can take a row out again. Each call gets a `FunctionCall`: the
arguments, the collation, and a `FunctionContext` with the clock, random bytes, the counters, and the limit on the
length of a value; an accumulator gives its value for the context alone. `FunctionError::text` is the text for the
person who wrote the statement. It can name what the arguments hold, so `Display` and `Debug` print the kind alone.

Sorting: `Sorter::new(vfs, order: KeyOrder, SorterSettings)`, then `insert` for each record, `sort`, and `next` with
`record`. It is stable. Past `SorterSettings::memory_limit` it writes sorted runs to one temporary file.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these. `Number`, `RealText`, `SubtypedValue`, and
`Instruction` hold an `f64`, so they have the loose `PartialEq` alone. `ValueOrder`, `IndexSource`,
`AccumulatorFunction`, `Program`, `ProgramBuilder`, `RoutineBuilder`, `FunctionContext`, `FunctionCall`, and `Sorter`
hold a collation, a function, or an open file, so they have no comparison.

## What a program can rest on

- A program is built for one text encoding, that of every database it names.
- A handle belongs to the `RoutineBuilder` that gave it out, and `build` refuses it in what another one of the program
  wrote, also for the same routine. The highest rowid of `AUTOINCREMENT` alone is a register of the main routine that a
  trigger reaches too: `ChooseRowid` and `RaiseTo` take it.
- `build` does not always see a handle of another program. It holds numbers alone, so where its builder has the same
  number there and its place exists here, it names what stands at that place. So use a handle in its own program only.
- The machine picks the record format: `MakeRecord` names none.
- Conflict clauses: `Abort`, `Fail`, and `Rollback` belong to a `Fail`. `IGNORE` and `REPLACE` are jumps and deletes the
  program writes out itself, as in SQLite.
- A subroutine, a coroutine, a row set, an accumulator, and an ephemeral tree are declarations of a routine, not values
  in a register. Each call of the routine has its own.

## Assumptions and limits

- A NaN is NULL everywhere, as SQLite stores none.
- `parse_real` takes about the first 19 digits into account, as `sqlite3AtoF`, so the last bit can differ from the
  nearest real, exactly where that of SQLite does.
- The builder refuses a routine with more than 16777216 registers, a cursor over more than 65535 columns, and a
  statement with more than 32766 parameters. The last is the limit of SQLite.
- A sorter that failed on its temporary file has given up its records: each call answers the same error until `clear`.
- Of the opcodes of SQLite these have no instruction, since the program can do without: `OP_OpenPseudo` (the columns of
  a sorter are read directly), the subtype `MEM_Cleared`, `OP_Expire`, `OP_MaxPgcnt`, the notes of EXPLAIN QUERY PLAN,
  and what only makes a plan faster: `OP_DeferredSeek`, `OP_SeekScan`, `OP_SeekHit`, `OP_IfNoHope`, the Bloom filters,
  `OP_RowCell`, and the hints of `P5`.
- `LIKE` and `GLOB` are functions and stand with them, in a later package.
- Not there either: virtual tables, auxiliary data of functions, the hooks and the shared cache of a connection, sorter
  threads, `NULLS LAST` as a flag of a key, and a conversion of whole texts between encodings.

## License

Apache License 2.0, see [LICENSE](LICENSE).
