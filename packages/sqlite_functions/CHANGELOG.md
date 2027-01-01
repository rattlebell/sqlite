# Changelog

What changed for a user of `rattlebell__sqlite_functions` in each release, the newest first.

## 0.4.0

### Breaking changes

- build on `rattlebell__sqlite_format` 0.3.0 and `rattlebell__sqlite_vm` 0.4.0 (#137, #143, #162)
  - A function takes and gives a `Value` of this `rattlebell__sqlite_format`, and fails with a `CallError` of this
    `rattlebell__sqlite_vm`. A program that names one of the two packages itself raises it along, and changes nothing
    else for this package.

### Features

- prove LIKE, GLOB, and the sum of integers (#167)
- prove how a format is read and an integer is written (#165)
- prove that a quoted text stays in its quotes and a written one in its limit (#161)
- prove that days and dates undo each other (#148)
  - The work of SuarezPM.

## 0.3.0

### Breaking changes

- build on `rattlebell__sqlite_vm` 0.3.0 (#24)
  - The `CallError` a function fails with is made by `CallError::failed` or `CallError::new`. `CallError::text` is a
    method that gives an `Option`, and `CallError::message` gives what to show.
- follow SQLite in calls with OVER and odd names (#55)
  - `append_character`, `count_tail_bytes`, `decode_character`, and `until_nul` are gone from here. `sqlite_format` has
    them.
- let a function run statements (#49)
  - `Implementation` has the new variant `Hosted`, for which a `match` over it needs an arm.
- know the functions that SQLite has for itself alone (#87)
  - `LookupError` has the new variant `Internal`, for which a `match` over it needs an arm: `FunctionRegistry::find`
    answers it for a call such as `sqlite_fail(a, b)`, which was `Unknown`. With another number of arguments such a call
    is `WrongArgumentCount`.
- let the errors grow without breaking a program (#100)
  - `DefinitionError` is `#[non_exhaustive]`, so a `match` over it needs an arm for the rest.

### Features

- give the source id and the overloaded function (#37)
- follow SQLite in calls with OVER and odd names (#55)
  - `FunctionRegistry::find_any` gives the function of a name that SQLite comes to first, whatever numbers of arguments
    it takes, by which SQLite words the message for a call that no function of the name fits.
- let a function run statements (#49)
  - `FunctionDefinition::hosted` makes a function that gets the statement around its call and can run programs within
    it, as `rtreecheck` does. `FunctionDefinition::takes_one_row` tells a function that is called for each row from one
    over a group or a window.
  - `quoted_name` writes a name for a statement of SQL, `short_real_text` and `exact_real_text` a real with at most 6
    significant digits or with all it has, and `ordinal_ending` the letters behind the number of a place.
- show functions and virtual tables by their names (#67)
  - `FunctionDefinition` has a `Debug`, which prints its name.
- share the helpers of the built-in functions with other packages (#69)
  - `integer_argument` and `real_argument` read an argument as a number, `real_value` makes the value of a function of a
    real, and `require_length` holds a length to the limit.
  - `FunctionDefinition::of_sqlite` is the function of a definition that is written in the code, with its properties.
- let a caller put its own function around a scalar one (#76)
  - `ScalarForms::by_place` makes the form of a scalar function for each place of a schema and for a statement.
  - `FunctionRegistry::take_built_in` takes the built-in functions for other settings and leaves those of the
    application with their places.
- write a text for sql and read one up to its nul (#94)
  - `quoted_text` writes a text in single quotes for a statement of SQL or a message, beside `quoted_name`.
  - `c_text_of` reads any value as `c_text_argument` reads an argument: as a text in UTF-8 up to its first NUL.

## 0.2.0

### Breaking changes

- build on `rattlebell__sqlite_vm` 0.2.0 (#16)
  - A function fails with the `CallError` of `sqlite_vm`, in place of a `FunctionError`.
  - A function is a closure without a name, so `ScalarForms` and `Implementation` hold an `Arc<ScalarFunction>`, an
    `Arc<AggregateFunction>`, or an `Arc<WindowFunction>` of `sqlite_vm`.
  - The name stands in the definition alone: `FunctionDefinition::new` takes it as its first argument,
    `Implementation::Inline` holds the `InlineFunction` alone, and `DefinitionError::NamesDiffer` is gone.
  - `Trust` is the type of `sqlite_vm`, which this package exports under the name it had.

### Features

- let another package define built-in functions (#17)

## 0.1.0

### Features

- add the package rattlebell__sqlite_functions (#15)
