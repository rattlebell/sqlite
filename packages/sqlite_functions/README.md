# @rattlebell/sqlite_functions

The built-in functions of [SQLite 3](https://sqlite.org/lang_corefunc.html), for Rattle: scalar, mathematical,
aggregate, and window functions and the dates, over the function types of `sqlite_vm`, with a registry that an
application adds its own to. It parses no SQL and runs no statement itself: the planner asks the registry which function
a call means and builds the program that calls it.

## What is proven

`bell check` proves what the contracts in `src/` state in the words of `specs/`. `lemmas/Laws.antt` holds the laws for
the proofs of a caller, who imports them from `Rattle.rattlebell__sqlite_functions.specs.Lemmas.Laws`.

### The calendar

`specs/Calendar.antt` has the Gregorian calendar by its rules alone: which years are leap years and how long each month
is. The contracts of `src/core/calendar.rt` hold for every date from -4713-11-24 to 9999-12-31, the range of SQLite:

- **From a day to its date.** `date_of` gives a date that the calendar has, and the moment lies on it.
- **From a date to its day.** `midnight` gives the first millisecond of a date, also for a day past the end of its
  month, which is one of the next. By the law `one_date` no two dates share a day, so the two functions undo each other.
- **Beside them.** `add_months` moves by exactly that many months and keeps the number of the day, `days_of_month` is
  the length of a month, `days_since_new_year`, `days_since_monday`, and `days_since_sunday` count the days they name,
  and `thursday_of_week` is the Thursday of the week from Monday on. `time_of` gives the hour and the minute.

`date_of` computes with integers where the C code has fractions such as 30.6001. A test compares the two on each of the
5,373,485 valid days.

### Quoted texts

- **No content leaves its quotes.** `quoted_name` and `quoted_text` give exactly the text up to its first NUL between
  two quotes, with each quote in it written twice. Where the bytes are no UTF-8, the replacement character stands for
  the damage, and no quote is lost to it. By the law `quoted_text_reads_back` a statement reads UTF-8 back as it was,
  and the quotes end where the result ends, whatever stands behind it but one more quote. `shown_reads_back` says so of
  a damaged text with what is shown of it.
- **In a format.** `%s`, `%q`, `%Q`, and `%w` put exactly what the precision leaves of a text into their field, quoted
  as the letter and `#` ask for it: with each quote twice, and for `unistr` with each control character as `\u` and four
  digits and each backslash twice. The word for NULL stands there without quotes.

### Formats and integers

- **How a format is read.** Any bytes are read as a directive without a panic. The flags, the width, and the precision
  of a directive are exactly those that stand there, and it ends behind the one letter that follows them and an `l` or
  `ll`. So each directive takes at least one byte. A width or a precision is the number that its digits write, of which
  SQLite keeps 31 bits, or `*`, for which the lowest 32 bits of an argument stand: a number below zero is its
  magnitude, for a width with `-`, and the smallest number of 32 bits counts as none.
- **How an integer is written.** `%d`, `%i`, and `%u` put exactly the decimal digits of an integer into their field,
  those of the smallest one too. The sign, the zeros up to the precision or the width, the commas, and the spaces
  around them stand where the flags ask for them. An integer without a width that is refused leaves the text as it was.

### Arguments

- **How an argument is read.** `argument` gives the value at its index. `utf8_text_of` gives the bytes of a text and of
  a blob, which are in the encoding of the database, as a text in UTF-8, the text that SQL writes for a number, and none
  for NULL. `c_text_of` and `c_text_argument` give the same up to the first NUL. `integer_argument` gives the integer
  that `sqlite_vm` reads in an argument.

### Texts and bytes

Each of these functions gives NULL where an argument it reads is NULL, but for `hex`, which then gives an empty text. A
number is the text that SQL writes for it, and a NaN is NULL.

- **Digits.** `hex` gives two upper-case digits for each byte of a text or a blob as it is stored. `unhex` gives exactly
  the bytes that the digits write in pairs, between which any ignored character may stand, and NULL where anything else
  stands there. By the law `encoded_reads_back` the digits of any bytes are read back as these bytes, whatever
  characters are ignored. `hex` fails exactly where twice the bytes and one, or the digits in the encoding of the
  database, are over the limit, and `unhex` where its bytes are.
- **A part.** `substr` takes exactly the places that its documentation names, for every start and count of 64 bits, the
  smallest and the largest among them: those bytes of a blob, and those characters of a text up to its first NUL. It
  fails exactly where the part is over the limit.
- **A place.** `instr` gives either 0 or 1 more than the bytes before a place that holds what it looks for, and of texts
  the characters before it. Its search ends for every text.
- **What is replaced.** The text is pieces with the pattern between them, and `replace` gives the same pieces with the
  replacement between them. It fails exactly where the length of the text and one, or the result, is over the limit. A
  pattern that is empty or begins with a NUL leaves the text as it is, also for a replacement that is NULL, and only a
  text over the limit fails there.
- **What is cut.** `trim`, `ltrim`, and `rtrim` take off a run of characters of the set and nothing else, at each step
  the first one of the set that fits, and stop where none fits. They fail exactly where the text that is left is over
  the limit, or, where a second argument is the set, 12 bytes for each of its characters are.
- **Escapes.** `unistr` gives the character of each `\XXXX`, `\+XXXXXX`, `\uXXXX`, `\UXXXXXXXX`, and `\\`, every other
  byte as it is, and everything from the first NUL on as it stands. It fails exactly where a backslash begins anything
  else, or where the text that is left is over the limit. By the law `escapes_read_back` a text that `format` or
  `unistr_quote` wrote with escapes is read back as it was.

### Patterns

`specs/Pattern.antt` says by a plain recursion which texts a pattern takes: what stands for any text takes each start of
what is left, and every other element takes one character. A set is its ranges and its negation.

- **What matches.** `matches` answers true exactly where the elements of the pattern take the whole text, for every
  pattern and every text, damaged ones too. It goes back to the last wildcard for any text alone, and the proof says
  that this is enough. It ends for all of them without a panic. A set that no bracket closes and an escape character at
  the end match nothing.
- **What `like` and `glob` give.** Whether the text matches the pattern, both up to their first NUL, and NULL where the
  pattern, the text, or the character of `ESCAPE` is NULL. They fail exactly where the pattern is longer than its limit,
  or where an `ESCAPE` that is not NULL is not exactly one character.

### Sums of integers

- **No sum wraps in silence.** `ExactSum::add_integer` gives the exact sum while it is an integer of 64 bits, and marks
  it as overflowed where it is none, which no further integer takes back. By the law `whole_is_exact` a sum from 0 on
  that is not marked is that of all its integers. `sum` fails for a marked one.
- **A window keeps the bits of its sum.** `ExactSum::subtract_integer` takes an integer out again. Out of a sum that is
  not marked it gives the exact difference, or marks it where that is no integer of 64 bits. By the law
  `window_keeps_the_bits` the 64 bits held after any steps are those of the sum of the integers that stayed. So where
  that sum is an integer of 64 bits and the one that is held is not marked, the two are the same.

### Texts of a window

`group_concat` and `string_agg` keep the texts of their rows in `JoinedTexts` of `src/core/joined_texts.rt`:

- **What is held.** Exactly the bytes of the texts that are left, in their order, each but the first behind its
  separator. By the law `sliding_holds_what_is_left` that is so whatever came in and went before.
- **Which text is refused.** The lengths of the separators are kept as runs of equal ones. A text is refused where its
  separator begins a run for which the function has no memory left, or where it stands behind 2^64 others. Then nothing
  changes.
- **What is given.** `text` and `into_text` give these bytes, and none where no text is left. As a value they fail
  exactly where they are over the limit, and none is NULL.

### Tiles

- **Which tile a row is in.** `tile_of`, by which `ntile` numbers the rows, gives each row of a partition its tile, from
  1 to the number of tiles, for all numbers of rows and tiles of 64 bits. By the laws `all_tiles_all_rows`, `one_tile`,
  `sizes_are_even`, and `larger_tiles_first` the tiles hold every row once, no two sizes differ by more than one, and
  the larger tiles come first.

### The choice of a function

- **Which function a call means.** `FunctionRegistry::find` gives the function with the exact number of arguments, and
  where there is none the one that wants the most of those that take the call. One of the application that takes the
  call goes before every built-in one. It fails exactly where neither has one, and what it gives has the name asked for
  and takes the number of arguments. By the laws `no_better_function` and `no_function` no other one of the same origin
  would go before it.
- **What changes the choice.** `register` and `remove` change the one function they name, of one origin alone, and give
  back what stood there. `take_built_in` changes the built-in ones alone. `find_any` gives a function of the name, one
  of the application first, and none only where there is none.
- **What a function can be.** A definition has a name of 1 to 255 bytes in lower case and at most 1000 arguments.
  `FunctionDefinition::new` refuses one for exactly the reason that its error names.

### The limit

- **A text that is written.** What `format`, `quote`, and `strftime` write stays below the size of the allocation that
  SQLite gets for the limit, whatever width or precision a format asks for: at most 127 bytes for a limit of 100, and
  at most 6 bytes above a limit of more than 1200. Space is refused exactly where the limit or the greatest `usize`
  leaves it no place. An append that is refused leaves the text as it was, and one that writes a field in parts leaves
  the parts before.
- **A value that is given back.** `text_value` and `blob_value` give exactly their bytes as a value, a text in the
  encoding of the database, and fail for exactly those that are longer than the limit, which binds a text in UTF-8 too.
  `require_length` fails for exactly the lengths above the limit.

### Not proven yet

- The seconds and their fractions, which are floating-point numbers, and every function that stands in none of these
  lists.
- Which conversion a letter of a format gives, and which argument a directive takes.
- What `%j`, `%J`, `%c`, `%r`, `%o`, `%x`, `%X`, `%p`, and the conversions of a real write. The limit binds them too.
- That a place `instr` gives is the first one, that a 0 means there is none, and that `replace` swaps every occurrence.
  All three need the theorem of critical factorization, on which the search rests. Tests compare it with a plain search.
- Whether a sum that overflowed is back in the range of an integer once a window takes an integer out of it, which is an
  estimate in reals as in SQLite. Were it wrong, `sum` could fail for an integer, or give one that is off by a multiple
  of 2^64. Nothing is said of a sum with reals.
- That `sum`, `ntile`, and `group_concat` take in each row of their group or frame, take out the one that leaves it, and
  give what they then hold. For `group_concat` the length that it takes out has to be that of the first text. Tests hold
  this.
- That `ntile` refuses a number of tiles that is not positive, and gives NULL where no row came.
- Which of its three words a `LookupError` is, which function of a name `find_any` chooses, and what
  `FunctionRegistry::new`, `overload`, and `functions` do.
- Which error a refusal is, since `CallError` of `sqlite_vm` states no contract.
- That nothing panics. These are total, so they end for every input without a panic: `matches`, `ExactSum::add_integer`,
  `ExactSum::subtract_integer`, `tile_of`, the functions of `JoinedTexts`, `FunctionRegistry::find`, `find_any`, and
  `remove`, `ArgumentCount::accepts`, `FunctionDefinition::name`, `arguments`, and `with_properties`, and what the
  functions on texts and bytes compute with once their arguments are read, in `src/core/`: the digits of `hex` and
  `unhex`, the span of `substr`, the search and the replacement, the set of `trim`, and the escapes of `unistr`. Every
  other function that the package exports can panic as far as the proofs know, and so can those of the calendar, so a
  `#[total]` caller cannot call one. `argument` does panic behind the last argument: the planner compares their number
  with that of the function, and no type of a call carries it on.

No proof says that `specs/` says what the calendar or SQLite is, which a reader has to compare.

## Example

The functions of a connection, with one of the application among them:

```rust
use rattlebell__sqlite_format::Value;
use rattlebell__sqlite_functions::{
    ArgumentCount, DefinitionError, FunctionDefinition, FunctionProperties, FunctionRegistry, FunctionSettings,
    LookupError, Origin, Stability,
};
use rattlebell__sqlite_vm::integer_of;

fn registry_with_double() -> Result<FunctionRegistry, DefinitionError> {
    let double = FunctionDefinition::scalar("double", ArgumentCount::Exactly(1), |call| {
        let number = integer_of(call.arguments[0].value.as_value_ref(), call.context.encoding);
        Ok(Value::Integer(number.wrapping_mul(2)).into())
    })?;
    // The same value forever for the same argument, so an index can hold it.
    let properties = FunctionProperties { stability: Stability::Constant, ..FunctionProperties::default() };
    let mut registry = FunctionRegistry::new(FunctionSettings::default());
    registry.register(Origin::Application, double.with_properties(properties));
    Ok(registry)
}

let registry = registry_with_double().unwrap();
assert_eq!(registry.find("DOUBLE", 1).unwrap().name(), "double");
assert_eq!(registry.find("double", 2).err(), Some(LookupError::WrongArgumentCount));
assert!(registry.find("upper", 1).is_ok());
```

## API

- `FunctionRegistry::new(FunctionSettings)` holds every built-in function, and `match` as one of the application, as
  SQLite has it on each connection. `find(name, argument_count)` is the function a call means, else a `LookupError`:
  `Unknown`, `WrongArgumentCount`, or `Internal` for one that SQLite has for itself alone, such as `sqlite_fail`.
  `find_any(name)` is the one SQLite comes to first whatever numbers of arguments it takes, by which it words the
  message for a call that no function of the name fits. `register(Origin, FunctionDefinition)` adds one and gives back
  the one it takes the place of, `remove` takes one of the application out, and `functions` lists all of them.
  `take_built_in` takes the built-in functions of another registry, such as one for other settings, and leaves those of
  the application with their places.
  `overload(name, ArgumentCount)` is for a name that only a virtual table gives a meaning, as
  `sqlite3_overload_function` is: it adds a function of the application whose calls fail with
  `unable to use function <name> in the requested context`. It leaves the registry alone where a function is there
  already: for `Exactly` one that answers a call with that number of arguments, also one that takes any number or that
  SQLite has for itself alone, and for `AtLeast` only one with the same `ArgumentCount`.
- `FunctionSettings`: the `TimeZone` for `localtime` and `utc`, the `LikeSettings`, the most memory an accumulator may
  hold, and the options `sqlite_compileoption_get` lists.
- `FunctionDefinition`: a name, an `ArgumentCount`, an `Implementation`, and `FunctionProperties`. `scalar` makes one
  from a closure, `hosted` one from a closure that can run programs within the statement that calls it, `aggregate` one
  from a closure that begins a `WindowAccumulator`, which serves a group and the frame of a window alike, and `new` one
  from any `Implementation`, whose functions are closures of the types of `sqlite_vm`. None of them knows its name: the
  planner gives that of the definition, which has it in lower case, to the builder of a program.
- `FunctionProperties`: the `Stability` (whether it is deterministic), the `Trust` (innocuous, or for direct use only),
  which is that of `sqlite_vm`, and whether it uses a collation and reads or gives a subtype. The default is what
  `sqlite3_create_function` gives a function without a flag.
- `Implementation` says what a program does for a call:
  - `Scalar`: it calls one of the `ScalarForms`. `like` has the `LikeShape` of `LIKE` and `GLOB`. A caller that puts a
    function of its own around another one does so for each form by `ScalarForms::by_place`.
  - `Hosted`: it calls a `HostedFunction` of `sqlite_vm` with the statement around the call, for a function that a
    module brings beside its tables, such as `rtreecheck`. What the function runs there follows "Tables that keep their
    data in the database" in the README of [`rattlebell__sqlite_vm`](../sqlite_vm/README.md).
  - `Inline`: it calls nothing, since the planner writes instructions for the `InlineFunction`.
  - `Aggregate`: it steps an accumulator over a group or over the frame of a window.
  - `Window`: it steps an accumulator over a frame, which can be a `FixedFrame` whatever the statement says.
  - `FrameRow` and `OffsetRow`: it reads the value of another row by a cursor, for `first_value`, `nth_value`, `lead`,
    and `lag`.

  `FunctionDefinition::takes_one_row` tells the first three, which are called with the arguments of one row, from those
  over a group or a window.
- `like_functions` and `glob_function` make these functions again for other `LikeSettings`.
- `TimeZone` is the trait of the local time, and `Utc` the zone without an offset.
- `SOURCE_ID` is the check-in of SQLite this package follows, which `sqlite3_sourceid` gives.
- For a package that adds functions SQLite has built in, such as those of JSON: `FunctionDefinition::of_sqlite` is the
  function of a definition that is written in the code, so that nobody has to handle its `DefinitionError`, and
  `FunctionProperties::BUILT_IN` are the properties of most of them. `argument` gives an argument of a call,
  `integer_argument` and `real_argument` read it as a number, `utf8_text_of` reads a value as a text in UTF-8,
  `c_text_of` one so up to its first NUL, and `c_text_argument` an argument as that. `text_value` and `blob_value` make
  the value of a function under the limit, which `require_length` asks before the bytes are gathered, and `real_value`
  makes one of a real, where a NaN is NULL. `out_of_memory` is the failure of a function that would keep more than
  `LARGEST_ALLOCATION`.
- For whoever writes SQL, a value, or a message as SQLite does by `sqlite3_mprintf`: `quoted_name` is a name in double
  quotes for a statement, `"%w"` there, and `quoted_text` a text in single quotes, `%Q`. Both end before the first NUL.
  `short_real_text` is a real with at most 6 significant digits, `%g`, and `exact_real_text` one from which it reads
  back as it was, `%!0.17g`. `ordinal_ending` has the `st` of `1st`, which `%r` writes.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these. `FunctionDefinition`, `Implementation`,
`ScalarForms`, `FunctionSettings`, and `FunctionRegistry` hold functions or a time zone, so they have no comparison.

## What the planner and the schema can rest on

- **Which function answers.** One of the application stands before one of the database, whatever their numbers of
  arguments are. Within one origin the exact number stands before `AtLeast`. The case of A to Z does not matter.
- **`Origin::BuiltIn` is for the database**, so also for a package that brings more functions, such as the JSON ones.
- **`PRAGMA case_sensitive_like`** takes out each `like` of the application that accepts 2 or 3 arguments, those with
  `AtLeast` too, then registers what `like_functions` gives as built-in. In SQLite such a function is gone for 2 and 3
  arguments alone; here it is gone for every number. From then on the `like` of SQLite is no longer deterministic,
  whatever the pragma sets, so an index refuses it: give each definition `Stability::Volatile` by `with_properties`.
- **A new limit on the length of a pattern** registers `like_functions` and `glob_function` as built-in.
- **The form for the schema.** `ScalarForms::in_schema(place)` is the function a CHECK constraint, a generated column,
  or an index calls, and `in_statement` the one everything else calls. They differ for the date functions, which refuse
  the clock and the local time in a schema with the error of SQLite. No function can tell by itself where it is called.
- **What may stand in the schema.** `Stability::Constant` may stand everywhere. `PerStatement` and `Volatile` may not
  stand in an index or a generated column, and in a CHECK constraint they may.
- **Inline functions** have no body, as in SQLite: `coalesce`, `ifnull`, `iif`, `if`, `likely`, `unlikely`, and
  `likelihood`. `ifnull` is `Coalesce` with two arguments. The planner checks that the second argument of `likelihood`
  is a constant from 0.0 to 1.0.
- **FILTER, DISTINCT, and ORDER BY** of an aggregate decide which rows step it, and in which order, so they belong to
  the planner. `ignores_order` says that the order does not matter to the function. `shortcut` says that the number of
  entries of a tree, or one end of an index, is the answer.
- **The bare columns** of a query with `min` or `max` are those of the last row whose step answered `RowUse::Kept`.
- **A frame that moves.** An aggregate gives rows back by `invert`. Where `moving` holds another function, as for `min`
  and `max`, that one follows a frame that gives rows back, and `function` stays for a group, for a frame that only
  grows, and for one with EXCLUDE, whose rows are gathered anew for each row. So a definition with `moving` needs a
  `function` that is an `AccumulatorFunction::Window`; `FunctionDefinition::new` refuses any other.
- **A sum over a frame** has the last bits of SQLite only if the rows leave and enter in its order: with a frame of
  ROWS each row leaves right after the last value that counts it, before the next one enters.
- **Subtypes.** Of the functions here `subtype` alone reads one. `min` and `max` of a group keep that of the value they
  give, and every other aggregate and window function drops it, as in SQLite.
- **Subtypes in a window.** The rows of a partition wait in a table, which holds no subtype. So for a function with
  `reads_subtype`, such as `json_group_array`, the program computes the arguments anew where a row enters the frame and
  where it leaves, as SQLite does. Every other function takes them from the table.

## The values

The functions give the value and the type `sqlite3` gives, or fail with its error, but for the mathematical functions
below and these cases:

- **The clock, the random bytes, and the counters** come with each call through the `FunctionContext` of `sqlite_vm`.
  This package reads none itself. `now` is one time for a whole statement.
- **`sqlite_version()` and `sqlite_source_id()`** answer the version and the check-in this repository ports, and
  `sqlite_compileoption_used` and `sqlite_compileoption_get` the options the settings name.
- **`concat` and `concat_ws` with a blob in UTF-16** give the whole blob as a text. SQLite copies as many bytes of its
  UTF-8 as the blob had before, so it cuts the text or reads past its end.
- **`median` and the percentiles** leave rows that never fall in the order they come in, as SQLite does. The two zeros
  are equal, so over 0.0, -0.0 `percentile_disc(x, 0)` is 0.0. Other rows they sort, with -0.0 before 0.0. SQLite
  leaves the order of the two to its quicksort, and over a frame that moves to its binary search, so there the sign of a
  zero can differ.
- **`format` near the length limit.** SQLite holds the size of its allocation against the limit, not the length of the
  text, so a call can fail although its text would be a few bytes shorter. This package follows a connection with the
  lookaside memory it has by default. Another build of SQLite can answer otherwise within a few bytes of the limit.
- **`group_concat` near the length limit** takes one byte less than the limit. SQLite rounds the size of its allocation,
  so at some limits it takes one byte more.
- **`ntile` with 2^31 rows or more in a tile** gives the right number of a tile. SQLite keeps 32 bits of the size of a
  tile, so it gives a wrong one.

What SQLite does and its documents say little of, which holds here too:

- **A text is read up to its first NUL** by `length`, `substr`, `unicode`, `unhex`, `like`, `glob`, `quote`, the date
  functions, and `format`, for its format and for each argument. `instr`, `replace`, `trim`, `upper`, `lower`,
  `concat`, `unistr`, `octet_length`, and `hex` take it whole, though `trim` not its set.
- **A damaged UTF-8** is no error. `length` and `substr` count a byte that is not ASCII with every tail byte behind it
  as one character.
- **`upper`, `lower`, and `like`** know the letters A to Z alone.
- **`min` and `max` of several arguments** are, of equal values, the last one and the first one. They and `nullif` keep
  the subtype of what they give.
- **`format`** ends its text at a directive that is unknown or cut, without an error, and keeps a lone `%` at the end.
  `%s`, `%q`, `%Q`, and `%w` count bytes, so a precision can cut a character; with the flag `!` they count characters.
  `%c` of NULL or of an empty text is a NUL. `%n` writes nothing and takes no argument. At most 100,000,000 digits stand
  behind a point.
- **`quote`** writes an infinity as `9.0e+999`, which reads back as one. `unistr_quote` differs from it only for a text
  with a control character.

## The dates

The date functions give the text of SQLite, and its reals to the last bit.

- **The local time** is that of the `TimeZone` in the settings, by default `Utc`. It is asked for times from 1970 to
  January 2038 alone. As in SQLite, another year has the local time of one from 1997 to 2003 with the same place among
  the leap years. A zone that answers `None` fails the function with `local time unavailable`.
- **`utc` guesses** at most four times, as SQLite does. A local time that no clock shows, in the hour daylight saving
  skips, gets the last guess.
- **A valid time** lies from -4713-11-24 12:00:00 to 9999-12-31 23:59:59.999, and everything else is NULL. SQLite looks
  at this only at the end and where a modifier needs the date, so a sum can go past 64 bits in between, and then goes on
  at the other end.
- **A time value out of range** counts as 2000-01-01 where `localtime` comes next, since SQLite forgets the failure
  there: `datetime(-5, 'localtime')` is a time in the year 2000, or late in 1999, not NULL.
- **In the schema** the forms refuse `now`, a call without a time value, `subsec` in place of a time value, `localtime`,
  and `utc`, but only a call that gets that far: a wrong time value or modifier before it gives NULL, as in SQLite.
- **`current_date`, `current_time`, and `current_timestamp`** are `PerStatement` and have one form, which a CHECK
  constraint may call.

## The mathematical functions

SQLite takes them from the library of C, whose last digits differ from one version to the next. Here each gives the real
nearest to the exact value, so that an index over an expression holds what a later version computes too. `sin`, `cos`,
`tan`, `pow`, and `power` promise a little less: an exact value within a part in 2^1000 of the middle between two reals
may be rounded as if it lay there. No argument is known to come so near.

So a result can differ from that of SQLite in the last digit. These are the largest distances to `sqlite3` 3.55.0 with
the library of glibc 2.39 on x86-64, in steps from one real to the next, over 100,000 random calls of each function and
the arguments at its edges. Another library or processor can be further away.

| Steps | Functions                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------- |
| 0     | `ceil`, `ceiling`, `floor`, `trunc`, `mod`, `sqrt`, `pi`, `radians`, `degrees`                             |
| 1     | `ln`, `log2`, `exp`, `pow`, `power`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `cosh`, `asinh` |
| 2     | `log`, `log10`, `sinh`, `tanh`, `acosh`, `atanh`                                                           |

`log(B,X)` is the quotient of two rounded logarithms, as in SQLite, so `log(10,1000)` is 2.9999999999999996. The time of
a call has no proved bound, since a value next to the middle between two reals takes more digits; the slowest argument
known takes about a millisecond.

## Limits

Hostile input is an error, never a panic:

- `FunctionContext::length_limit` binds every value a function makes, and the text `group_concat` holds. As in SQLite,
  `upper`, `lower`, and `replace` count one byte more than the text has, `hex` one more than its digits, and `trim` 12
  bytes for each character of its set. `zeroblob` allocates its bytes at once, so set the limit to what the process may
  spend on one value.
- `FunctionSettings::accumulator_limit` binds what an accumulator keeps for each row, with `out of memory`: the numbers
  of `median` and the percentiles, the candidates of `min` and `max` over a frame that moves, and the lengths of the
  separators of `group_concat`. The default is the largest allocation of SQLite.
- `LikeSettings::pattern_limit` binds a pattern of `LIKE` and `GLOB`, by default to 50000 bytes, since the time of a
  match grows with the pattern times the text. A text counts in UTF-8, a blob with the bytes it has.
- `instr`, `replace`, and `trim` and `unhex` with a set take a time close to the sum of the lengths, where SQLite can
  take their product.

## Left out

- The known answers of the inline functions and of `lead` and `lag`, since the package that writes their instructions is
  the first one that can run them.
- `load_extension`, since an extension is a library of C.
- `soundex` and `sqlite_offset`, which SQLite has only if it is built with an option, and `sqlite_log`, since there is
  no log.
- The functions that SQLite has for itself alone: those of its ALTER TABLE, such as `sqlite_rename_table`, and those of
  its tests, such as `affinity`. The registry knows their names and the numbers of their arguments, since SQLite gives a
  call of one messages of its own.
- WITHIN GROUP, an option of the build that the parser of `sqlite_syntax` leaves out too.
- The JSON functions, which come as `sqlite_json` over the same registry.

## License

Apache License 2.0, see [LICENSE](LICENSE).
