# @rattlebell/sqlite_json

The [JSON functions of SQLite 3](https://sqlite.org/json1.html), for Rattle: every function and operator with its form
for [JSONB](https://sqlite.org/jsonb.html), the aggregates, and `json_each` and `json_tree` as virtual tables. The
functions join the registry of `sqlite_functions`, and the tables are modules of `sqlite_vm`. It parses no SQL and runs
no statement: the planner builds the programs that call them.

## What is proven

`bell check` proves what the contracts in `src/` state in the words of `specs/`. `lemmas/Laws.antt` holds the laws for
the proofs of a caller, who imports them from `Rattle.rattlebell__sqlite_json.specs.Lemmas.Laws`.

### The elements of JSONB

`specs/Element.antt` has an element as the format describes it: its type and the size of its payload in a header, and
the payload behind that.

- **Any bytes can be read.** At any place of any bytes a read gives exactly the element that begins there, or nothing
  where its header or its payload runs past the end. It never panics, and the payload it names lies within the bytes.
  As in SQLite a size of 4 GiB or more is read as running past the end.
- **What is written reads back.** An element is written with the shortest header that holds its size, and changes no
  byte before it. By the law `element_reads_back` one with a payload below 4 GiB reads back with its type and its
  payload, whatever stands before and behind it.
- **A new size of a container** changes its header alone. Every byte before the header and behind it stays, also where
  the new header is longer or shorter. This write panics only where the place it is given for the header ends before it
  begins, or past the end of the bytes.

### The escapes of a text

`specs/Escape.antt` has the escapes of [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259), section 7, and those that
[JSON5](https://spec.json5.org) adds. What a damaged escape stands for, and when two labels are the same, follows the
function of SQLite that each word names.

- **An escape gives exactly the character it names**, and the two halves of a surrogate pair give one. A backslash
  before a line break stands for nothing, so such an escape gives the character behind the break. Any bytes can be read:
  an escape without a meaning gives `INVALID_CHARACTER`, which is the number of U+99999 too.
- **Every read moves on.** By the law `escape_is_inside` an escape takes at least one byte, and none behind the end of
  its text.
- **Every character has an escape that reads back.** By the law `escape_reads_back` the `\uXXXX` of a character, or the
  two of its surrogates, give that character, whatever stands behind them.
- **A text of SQL** gets exactly the bytes of the characters that its escapes name, but for two that SQLite leaves out
  as well: U+99999, since nothing tells it from an escape without a meaning, which only a damaged blob holds, and a NUL
  with which the text ends behind a line break.
- **Two labels are the same** exactly where their bytes are, if neither has escapes. If one has some, only what the two
  stand for up to the first NUL counts.

### The check of a damaged blob

`specs/Validity.antt` says which elements are well-formed, as the format and RFC 8259 or JSON5 have them, and where the
first fault of any other lies, in the order in which `jsonbValidityCheck` of SQLite looks for one.

- **The check is exact.** For any bytes it finds no fault exactly where the element they begin with is well-formed and
  has at most 1000 levels, itself among them, and else it gives the place of the first fault. It never panics, and it
  ends on every blob.
- **A fault lies in the blob.** By the law `fault_is_inside` its place is a byte of the blob, or the end of it, where
  the blob is empty or the last label of an object has no value.
- **A blob is taken for JSONB** exactly where SQLite takes it for that: one element of a known type fills it, `null`,
  `true`, and `false` have no payload, and it is well-formed where a short text of JSON could begin like it.
- **The check departs from the documents where SQLite does.** A text with escapes of JSON may hold a backslash before a
  NUL, and in JSON5 any two bytes behind `\x`. JSON5 with U+99999 directly behind a line break with a backslash is a
  fault, although the parser takes it, since SQLite uses that number for an escape without a meaning. Whether the bytes
  from 0x80 on are UTF-8 is not checked.

### The parser of a text

`specs/Json.antt` has the grammar of RFC 8259, token by token, with the value that a text of it stands for.
`specs/Value.antt` has such a value as a tree, with the bytes that JSONB has for it. A text ends at its first NUL.

- **JSON is read exactly.** A text is read as JSON, and not as JSON5, exactly where it is JSON of RFC 8259 with at most
  1000 arrays and objects in one another. Its JSONB is the bytes of the value it stands for: everything in its order, a
  double label as often as it stands there, and each number and text with the characters it is written with.
- **JSON5 gives one whole value too.** Where a text is read as JSON5 it is no such JSON, and its JSONB is the bytes of
  one value all the same, whose arrays and objects nest as deep at most, and whose labels are texts with a value each.
- **Every text comes to an end.** The parser never panics. It tells a fault only where a text is no such JSON, and its
  place is one of the text, or the end of it.
- **What it makes of JSON passes the check.** By the law `json_has_no_fault` the check finds no fault in the JSONB of a
  text of JSON. The law needs that JSONB to be shorter than 4 GiB, since a longer payload does not read back, and at
  most 1000 levels in it. The parser takes one more: where 1000 arrays and objects stand in one another, a number in the
  innermost is on level 1001, which the check refuses as `jsonbValidityCheck` does.
- **What the package wrote reads back.** A text that it wrote itself is not checked again: where that is such JSON, its
  JSONB is the bytes of the value it stands for.
- **The grammar departs from RFC 8259 where SQLite does.** A text in quotes may hold any bytes from 0x80 on, whether
  they are UTF-8 or not.

### The text that is written

`specs/Text.antt` has the text of RFC 8259 for a value of JSON, and the string of it for a text of SQL: two quotes, and
between them each byte as it is, or its escape where the RFC demands one.

- **JSONB becomes JSON of the same value.** Where a well-formed value of JSON or JSON5 stands in a blob, the package
  writes exactly the text of that value, every element in its order, for `json` without a blank and for `json_pretty`
  with its line breaks and its indent. Containers may nest as deep as the limits below say. By the law `bytes_stand`
  the bytes of a well-formed value below 4 GiB stand for it wherever they lie in a blob.
- **The plain and the pretty text have a walk each**, both proven against the one `text_of` with a layout. SQLite treats
  four things otherwise in the pretty text, each of which would be a branch in every step of a common walk: it stops one
  level before, and in a damaged blob it writes a label that is an array or an object on one line, takes a value that
  reaches past its object, and reads the value of a last label without one from behind the object.
- **That text is JSON, and the parser reads the value back.** By the law `text_reads_back` it is one text of RFC 8259 in
  any layout of blanks, and stands for the value in the elements that JSON has. By `standard_is_plain` that one is a
  value of JSON, and by `stays_sound` it nests no deeper than the other, each label with its value. By `value_is_plain`,
  `plain_is_standard`, and `plain_is_itself` a value that was read from JSON comes back as it was, with each number and
  each text in the characters it had.
- **JSON5 keeps its values.** By the law `plain_keeps_number` a number is written as the same number: an integer in base
  16 in base 10, and a real with the 0 that it lacks beside its point. By `plain_keeps_characters` a text is written
  with the same characters up to its first NUL.
- **A text of SQL becomes exactly its string**, whatever bytes it has. By the law `string_reads_back` the grammar reads
  it as one string up to its own closing quote and not before, whatever stands behind it, and by `content_reads_back`
  its escapes give the text again, byte for byte.
- **A real of SQL becomes a number.** By the law `real_is_number` its text is one number of JSON: the digits that
  `sqlite_vm` gives for it, `9.0e+999` for an infinity, and `null` for a NaN.
- **Any blob can be written.** For any bytes the walk comes to an end and never panics, and the text grows within the
  limit or fails.
- **The limit holds.** An append makes no text longer than the limit and two bytes, which SQLite finds too long only as
  a value, or than 100 bytes where the limit is lower. It fails only where the text before it and what it appends, with
  5 bytes more for a string and 100 more for a real of SQL or an element of JSONB, are together longer than the limit
  and one byte. A text that failed takes nothing more.
- **What is written is handed out.** That is the text with nothing added and nothing lost, or an error where it failed.

The laws leave out what SQLite does not keep either:

- An escape without all its digits and a backslash before a NUL, which the check of JSONB lets pass, and an integer in
  base 16 that no `i64` holds, which is written as a real. `IsExact` in `specs/Text.antt` names the three.
- A text of JSON5 that is no UTF-8. An escaped line break can part the bytes of a character there, which join once the
  break is gone. The two halves of a surrogate pair can join in the same way, so `plain_keeps_characters` counts in
  units of UTF-16.
- What stands in a text behind its first NUL. Every byte of it is written, but no law compares its characters.

### Not proven yet

- That a public function is total. None is yet, neither `register` nor `modules`, so a `#[total]` caller cannot call
  one. The claims above are those of `src/bytes.rt`, `src/element.rt`, `src/escape.rt`, `src/parse.rt`, `src/text.rt`,
  `src/token.rt`, and `src/validity.rt`, inside the package.
- What the writer makes of a damaged blob, beyond its end. As in SQLite it looks at the headers alone, so it can write
  a text that is no JSON from a payload that is none, and the tests compare those bytes with the ones of SQLite.
- What is written of a whole value with an integer in base 16 that no `i64` holds. Of the integer alone it is proven
  that the real in its place is a number, and not that it is the one next to it.
- What `remove_first_element`, with which a window takes a row out of a text, `immediate_error`, and
  `has_outgrown_buffer` of `src/text.rt` do. That `finish` and `text` end without a panic is not proven either, since
  the errors of `sqlite_vm` that they give have no contract.
- That a text fails at the very byte at which SQLite does, where it is one or two bytes over the limit. The tests have
  cases of that edge.
- The longer header that `stretched_to` of `src/element.rt` gives an element to fill a place. It has no contract yet.
- Which texts are JSON5, and which value one stands for. So a text could be refused that is JSON5, or read as another
  value. Of a fault only the bounds of its place are proven, and not that SQLite tells the same place.
- For which texts of JSON5 the check finds no fault in their JSONB. It finds one in that of the text with U+99999 named
  above, and that there is no other such text is not proven.
- Which JSONB `parse_written` of `src/parse.rt` gives for a text that is no such JSON, as the package writes one from a
  damaged blob. Only that it ends on every text and never panics is proven.
- Anything of the functions outside of these seven files, which have no contract.

No proof says that `specs/` says what the format of JSONB, RFC 8259, JSON5, and the functions of SQLite say, which a
reader has to compare.

## Example

The functions of a connection, with those of JSON among them:

```rust
use rattlebell__sqlite_functions::{FunctionRegistry, FunctionSettings};
use rattlebell__sqlite_json::{modules, register};

let mut registry = FunctionRegistry::new(FunctionSettings::default());
register(&mut registry);
assert_eq!(registry.find("->>", 2).unwrap().name(), "->>");
let names: Vec<String> = modules().iter().map(|module| module.name().to_string()).collect();
assert_eq!(names, ["json_each", "json_tree", "jsonb_each", "jsonb_tree"]);
```

## API

- `register(&mut FunctionRegistry)` adds every function as one of `Origin::BuiltIn`, the operators `->` and `->>` under
  their own names.
- `modules()` gives the modules of `json_each`, `json_tree`, `jsonb_each`, and `jsonb_tree`. Each has an eponymous table
  alone, which `VirtualTable::eponymous` of `sqlite_vm` makes the handle of. The arguments of the call are its hidden
  columns `json` and `root`.
- `JSON_SUBTYPE` is the subtype of a text that is JSON. A function puts such a text into other JSON as it is, and any
  other text as a string.

## What a caller can rest on

- **JSON goes in as a text or as a blob.** A text is JSON or JSON5 of any form SQLite reads, and ends at its first NUL.
  A number is read as its text. A blob is JSONB where one element fills it, and else the text of JSON as a blob, in the
  encoding of the database. A blob whose first byte is `[`, `{`, or a digit could be either. With a payload of at most 7
  bytes it is JSONB only if it is well-formed as a whole, and with a longer one it always is JSONB if its size fits.
- **JSON goes out as SQLite writes it**: the members in their order, a double key as often as it stands there, and each
  number of JSON with the digits it was written with. JSON5 becomes plain JSON: a number in base 16 one in base 10, an
  infinity `9e999`, and `NaN` the `null` that SQLite makes of it.
- **JSONB is that of SQLite byte by byte**, so each of the two reads what the other wrote. It keeps the digits and
  the escapes of the text: only a value of SQL has the character for an escape, and only a comparison of keys looks
  behind one.
- **A damaged blob** is an error where the walk meets the damage, `malformed JSON`, and not before, as in SQLite, which
  checks a blob only as far as it walks. So `json_type` or `json_extract` can answer for one that `json` refuses. No
  blob makes a function panic or read past its end. `json_valid` with the flag 8 checks the whole of one, and with the
  flag 4 only what tells it from a text.
- **A wrong path** is an error only where the walk comes to the fault: behind a step that finds nothing it stays unseen.
  The error quotes the path, so it can hold content of the database.
- **The edits of one call run in the order of its arguments**, each on what the one before left, and an error in one is
  the error of the call. `json_set` and `json_insert` make the containers a path still needs, but pass over no place of
  an array: `$.a[1]` puts nothing into `{}`. NULL for a path passes the pair over, and makes `json_remove` give NULL.
- **A value of SQL becomes JSON** as in SQLite: a text a string, unless it has the subtype of JSON, a blob what it is as
  JSONB, and any other blob the error `JSON cannot hold BLOB values`. An infinity is `9e999` where an edit puts it in,
  and `9.0e+999` in an array or an object that is built. `jsonb_array`, `jsonb_object`, and the aggregates for JSONB
  parse the text that their twins give, so JSON5 in JSONB does not outlast them.
- **An aggregate over a window** takes the row that leaves the frame out of the text, so a frame that moves is not
  gathered anew for each row. `json_group_object` leaves out a row whose label is NULL. The aggregates read the subtypes
  of their arguments, and the README of `sqlite_functions` says what a planner does for that in a window.
- **The rows of a table** come in the order of the JSON, their rowids counted from 0. `id` and `parent` are places in
  the JSONB, which rise but leave gaps. `root` is `$` where the call gives none. Without the JSON, with NULL for it or
  for the root, and with a root that leads nowhere, a table is empty. `value` has the subtype of JSON where it is an
  array or an object, in the tables for JSONB too.
- **A table over a damaged blob** gives the rows before the damage, and then the error `malformed JSON`. The row of the
  damaged element can still come out where the statement does not read its value.
- **The subtype** `JSON_SUBTYPE` is on each text that is JSON but the one of `json_pretty`, and on what `json_extract`
  gives if it is an array or an object. JSONB needs none, but as in SQLite `jsonb_array`, `jsonb_object`,
  `jsonb_group_object`, and a `jsonb_group_array` without rows have it too.
- **The parsed text** stays in the memory of the statement, the four used last, so the next row with the same text does
  not parse it again. A number and a blob that are read as a text are parsed each time, and so is each argument of
  `json_valid` and `json_error_position`. As in SQLite a text that an edit wrote is there with the JSONB it was written
  from, but for some that are shorter than 100 bytes. So the bytes of `jsonb(json_set(…))` can be others than a parse of
  that text gives, such as `0x10` for a 16; they are the same JSON.

## Limits

- Where a statement keeps an equal text twice, from a parse and from an edit, SQLite tells the answer of an edit by its
  address, and gives any other argument the one used least recently. In a database of UTF-16 it converts each answer, so
  there every argument is such a one, here too. A value has no address here, so in UTF-8 an argument with the subtype of
  JSON gets the one used last. That can be another one than in SQLite where the text comes from no edit, such as in
  `jsonb(json('16'))` behind `json_set('0x10', '$.a', 1)`, or where two edits in the arguments of one call write the
  same text. Then the JSONB can hold a number or a text in another form, such as `0x10` for a 16.
- Arrays and objects nest at most 1000 deep, which is `JSON_MAX_DEPTH`. A text with deeper ones is malformed, and JSONB
  with them, which SQLite can be given but does not make, is the error `JSON nested too deep` where it becomes a text.
  `json_pretty` stops one level before. A path of 1000 steps that all lead somewhere is `JSON path too deep`, and so is
  one that would make more than 1000 containers.
- Where a text of `json_pretty` fails before a value that stands one level too deep, such as in its label, the first
  error is the answer. SQLite still opens that value, and answers `JSON nested too deep`.
- No value overflows the stack: what a walk knows of the open arrays and objects stands on the heap. The functions and
  the tables need less than 32 kB of stack, however deep a value nests.
- SQLite writes a text of 1001 levels where the last edit of a call made containers, and cannot read it back. Here it is
  the error `JSON nested too deep`.
- `FunctionContext::length_limit` binds each value a function gives and the text an aggregate gathers. As in SQLite a
  text can fail some bytes before the limit, up to 100 where the package writes a number of its own. The text from which
  `jsonb_array`, `jsonb_object`, `jsonb_extract` with more than one path, and the aggregates for JSONB make their JSONB
  has no limit, as in SQLite.
- A `json_group_object` whose text fills the limit but for its last bracket is NULL and no error, as in SQLite. SQLite
  keeps the error of that bracket all the same, and can raise it at the next step of the aggregate: at a later row of
  the window, or at the first row of the next group. This package drops the error, so a later row of the window is NULL
  too, and the next group gets its own object. With the comma before a member it is the other way round: where that is
  over the limit at the last row of a window, SQLite can give NULL, and this package always gives the error.
- That limit is also the only bound on what `json_pretty` makes of a damaged blob: SQLite writes some bytes of one again
  and again, so a hundred of them can become megabytes. Set a lower limit for blobs of an unknown origin.
- `json_tree` and `jsonb_tree` go into JSONB of any depth, since the bound of 1000 is one of the text. The walk takes
  linear time, but `value` and `fullkey` are written anew for each row, so over deep JSON a statement that reads them
  takes time and gives bytes that grow with the square of its size, as in SQLite.

## License

Apache License 2.0, see [LICENSE](LICENSE).
