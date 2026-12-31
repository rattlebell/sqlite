# @rattlebell/sqlite_rtree

The [R-tree of SQLite 3](https://sqlite.org/rtree.html), for Rattle: tables of boxes in 1 to 5 dimensions that find what
overlaps a box without a look at every row, and the tables of polygons and the functions over them that
[Geopoly](https://sqlite.org/geopoly.html) adds. The tables are modules of `sqlite_vm`, and their trees have the format
of SQLite byte for byte, so each of the two reads and changes what the other wrote.

The section below says what its proofs cover. The functions of the API are partial, so a `#[total]` caller cannot call
them yet.

## What is proven

`bell check` proves these claims in the words of `specs/`, which follow `rtree.c` and `geopoly.c` of SQLite and its
pages on the R-tree and on Geopoly. The contracts in `src/` state what one function does, and the lemmas in `lemmas/`
what follows.

Of what the nodes of one tree have in common (`core/shape.rt`):

- A tree has 1 to 5 dimensions and nodes of 448 to 65,472 bytes: the type has no other value. The size of the nodes on
  a page, how many cells fit into one, and how few a split leaves in one are those of SQLite.
- So 9 to 4,091 cells fit into a node, and their count always fits into its 2 bytes. The fewest of a split are 3 at
  least, and twice as many always fit.

Of a node (`core/node.rt`), for any bytes that a file holds:

- They are a node exactly where they are as many as the nodes of the tree have and say no more cells than fit. All
  others are damage, and no read or write of a cell goes past the end of the node.
- A cell is read exactly as its bytes state it. One that is written reads back with its id and each bit of the
  coordinates that the tree has, and with 0 for those it does not have. So a cell that was read reads back as it is,
  from whatever node of the tree it is written to.
- A cell that is put behind the others, in place of one, or taken out changes no other cell and not their order. One
  that does not fit is refused, and nothing changes. None of this changes the depth that the first node says, and a new
  depth changes no cell.
- These functions panic only where they are asked for a cell that the node does not have.

Of a split (`core/split.rt`, `core/tree/insertion.rt`):

- A cell that is put into a node with room stands behind the others. Where the node is full, two new nodes of the same
  tree have its cells and the new one: none is lost, and none comes twice.
- Each of the two has at least the fewest cells that SQLite leaves in a node, and at most as many as fit.
- This holds whatever the boxes are, also around a NaN, since it does not rest on how they compare.

Of a search (`core/search.rt`, `core/search/constraint.rt`):

- A search takes a constraint only on a coordinate that its tree has, two for each dimension. A list with any other one
  gives no search.
- So the comparison of a row or a node with a value never reads past its coordinates, and this stays so for the whole
  search, whatever a query function does or answers.

Of a polygon (`core/polygon.rt`) and its text (`geopoly/json.rt`):

- A polygon has 3 to 16,777,215 vertices: the type has no other value.
- Any bytes are read as a blob exactly as the format states it, in both orders of the bytes, or refused: where they are
  too few or too many for the number of vertices they say, where the first byte stands for no order, and where the
  vertices are fewer than 3. No read goes past the end.
- A polygon is written as the format states it, with the lowest byte of each coordinate first, and reads back as the
  same polygon with each bit of its coordinates, also those of a NaN and the sign of a zero.
- The reader of a text ends, reads inside the text, and never panics, whatever the text is, as long as the reader of a
  single number does the same.

Not proven, only tested:

- That the changes and the searches ask only for cells that are there, and that a change of a node ends: the writes of
  `sqlite_format` that it calls do not state it.
- What stands behind the last cell of a node, where one that was taken out leaves its bytes, as in SQLite.
- The arithmetic over boxes, whose coordinates are floating-point numbers, the box around all cells of a node, and the
  search for an id in one.
- Which cells go to which of the two nodes, and that a split ends and does not panic.
- That the two nodes of a split are written, numbered, and mapped as SQLite does it.
- Where a cell goes and how a tree is condensed, and what `rtreecheck` finds.
- Whether a comparison answers rightly, since the coordinates are floating-point numbers.
- Which nodes and rows a search meets, in which order they leave its queue, and how many it says are queued.
- That a search ends without a panic.
- Which polygon a text stands for, and that the reader of a single number, which is that of `sqlite_vm`, ends and never
  panics.
- The arithmetic over polygons: the area, the box around one, a transform, a regular one, where a point lies, and how
  two lie to each other.
- The plans, and everything that reads or writes a table.

That the files of `specs/` say what SQLite says is for a reader to compare.

## Example

What a connection takes in, with a query of the application that SQL asks as
`SELECT id FROM places WHERE id MATCH circle(45.3, 22.9, 5)`:

```rust
use rattlebell__sqlite_functions::{FunctionRegistry, FunctionSettings, Origin};
use rattlebell__sqlite_rtree::{geometry, modules, query_function, register};
use rattlebell__sqlite_vm::CallError;

let names: Vec<String> = modules().iter().map(|module| module.name().to_string()).collect();
assert_eq!(names, ["rtree", "rtree_i32", "geopoly"]);

let mut functions = FunctionRegistry::new(FunctionSettings::default());
register(&mut functions);
assert!(functions.find("rtreecheck", 1).is_ok() && functions.find("geopoly_area", 1).is_ok());

let circle = geometry(|numbers, coordinates| {
    let (&[x, y, radius], &[x0, x1, y0, y1]) = (numbers, coordinates) else {
        return Err(CallError::failed("circle takes x, y, and a radius, in a table of two dimensions"));
    };
    Ok((x - x.min(x1).max(x0)).hypot(y - y.min(y1).max(y0)) <= radius)
});
functions.register(Origin::Application, query_function("circle", circle).unwrap());
```

## API

- `modules()` gives the modules.
  - `rtree` has coordinates that are floats of 32 bits, and `rtree_i32` integers of 32 bits.
    `CREATE VIRTUAL TABLE places USING rtree(id, x0, x1, y0, y1, +name)` names the id, two columns for each dimension,
    and auxiliary columns behind a `+`, at most 100 columns in all.
  - `CREATE VIRTUAL TABLE areas USING geopoly(name, kind TEXT COLLATE nocase)` makes a table with the column `_shape`
    for a polygon and up to 100 columns of your own.
- `register(&mut FunctionRegistry)` adds the functions as those of `Origin::BuiltIn`.
  - Those that look into a tree: `rtreenode(dimensions, node)` shows the cells of a node, `rtreedepth(node)` how deep
    the tree is, by its first node, and `rtreecheck(table)` or `rtreecheck(database, table)` answers `ok` or what is
    wrong.
  - Those over polygons: `geopoly_area`, `geopoly_bbox`, `geopoly_blob`, `geopoly_ccw`, `geopoly_contains_point`,
    `geopoly_json`, `geopoly_overlap`, `geopoly_regular`, `geopoly_svg`, `geopoly_within`, `geopoly_xform`, and the
    aggregate `geopoly_group_bbox`, which is for a group alone and not for a window.
- `query_function(name, function)` is the function of SQL for a query that stands behind MATCH.
  - `geometry` makes one from a closure that answers yes or no for a box, `sqlite3_rtree_geometry_callback` in C.
  - `QueryFunction` is `sqlite3_rtree_query_callback`: `begin` gets the arguments of the call, each a `QueryParameter`,
    and gives the `TreeQuery` of one search.
  - `TreeQuery::judge` gets each `Region`, the box of a node or of a row, with its level, the rowid of a row, what the
    query said of the node around it, and how many regions still wait on each level. Its `Judgement` says with `Within`
    how much of the region the query asks for, and with a score when its turn comes, the lowest one first. What the
    query keeps from one region to the next are its own fields.

`Within` has the lawful `Eq`, `Ord`, and `Hash`. `QueryParameter`, `Region`, and `Judgement` hold an `f64`, so the first
one has the loose `PartialEq` alone, and the other two have no comparison.

## What a caller can rest on

- **The bytes are those of SQLite.** The same statements give the same nodes in the shadow tables `_node`, `_parent`,
  and `_rowid`, and the same `changes()`, `total_changes()`, and `last_insert_rowid()`, which tell of the rows of the
  shadow tables too. A coordinate that no float of 32 bits holds is rounded so that the box grows.
- **It works on the shadow tables by SQL**, through `HostStatement::prepare_sql` of `sqlite_vm`, so the connection needs
  a `SqlCompiler`. `rtreecheck` reads the table too, which takes a compiler that plans a query over a virtual table, as
  `sqlite_planner` does; `PRAGMA integrity_check` asks the table for the same report without that.
- **A table keeps no node from one change to the next.** So a transaction or a savepoint undoes a change in the shadow
  tables alone, and the table asks to hear of neither.
- **A plan is that of SQLite**, with its number, its text, and its cost: 1 is the search by the rowid, and 2 the one
  through the tree, with a letter and a digit for each constraint, such as `D0B1`. Beside a MATCH it is always 2. Over
  polygons it is 1 `rowid`, 2 `rtree` for `geopoly_overlap`, 3 `rtree` for `geopoly_within`, or 4 `fullscan`.
- **What a row can break is looked at before the first write**: the order of the two ends of a box or whether there is a
  polygon, whatever the conflict clause says, and then the id, where REPLACE takes out the row that has it. A statement
  that changes one row in a transaction begun by hand has no savepoint, as in SQLite, and only damage or a failing file
  stops it later.
- **While a scan of the table stands on a row, the table takes no change**: `database table is locked`. So a statement
  that changes the rows it finds gathers them first, as the planner of SQLite has it.
- **Damaged shadow tables are never a panic.** What a statement finds is an error, `database disk image is malformed`:
  a node that is missing, is too small for its cells, or is reached twice, a tree of more than 40 levels, a row without
  its leaf. A search holds at most five nodes and meets each one once, so it ends. `rtreecheck` ends too, where cells
  lead to the same nodes again and again.
- **Not every damage is found, as in SQLite.** Where `_rowid` leads a row to a node above the leaves, and a cell there
  has the number of the row, a DELETE of the row takes out every row below that cell in place of it, without an error.
  `rtreecheck` finds this damage before and after.
- **A query function gets what the file has.** In a damaged tree the least coordinate can be above the greatest one, or
  be no number. The coordinates of `rtree_i32` come as `f64` too, which holds each of them.
- **The value of a query function** means something behind MATCH in the same statement alone. No text of SQL and no file
  can forge one.
- **The errors name tables and columns**, and hold no value of a row. The report of `rtreecheck` has rowids.

## The polygons

- **A polygon goes in as a text of JSON or as a BLOB** and comes out as SQLite writes it, bit for bit. Its coordinates
  are floats of 32 bits. The BLOB has the lowest byte of each first, as SQLite has it on a processor of x86 or ARM, and
  one with the highest byte first is read too. `_shape` keeps a text as its BLOB, and a BLOB as it came.
- **What is no polygon is NULL** for a function, never an error: a text whose last vertex is not the first one again or
  that has fewer than 3 others, or a BLOB of another length than its first 4 bytes say. A BLOB has at most 16,777,215
  vertices, and a text as many with the one that closes it. `_shape` refuses it with
  `_shape does not contain a valid polygon`.
- **The text need not be JSON to the last byte.** As in SQLite, `[[,1],[e5,2],[3,3],[0,1]]` has two coordinates that
  count as 0, and an array may end without its bracket behind a comma, so `[[0,0],[1,0],[1,1],[0,0,]` is a triangle.
- **`geopoly_overlap(_shape, P)` and `geopoly_within(_shape, P)` search the tree** where they stand in a WHERE with the
  column first. The search then fails with `SQL logic error` where P is no polygon. The other way round every row is
  looked at.
- **`geopoly_within(P1, P2)`** is 1 where P1 lies within P2 and 2 where they are the same, as the code of SQLite has it.
- **A polygon whose edges cross** has relations that follow from the steps of SQLite and not from its area: it can
  overlap itself with 1 in place of 4.
- **The columns of your own** are written as in a CREATE TABLE. Their type, `COLLATE`, and `HIDDEN` count. NOT NULL
  and a primary key show in the pragmas and refuse no row, and UNIQUE, CHECK, and a DEFAULT do nothing.
- **Nothing checks the tree of such a table**, as in SQLite: `PRAGMA integrity_check` says nothing of it, and
  `rtreecheck` that it is none.
- **Time.** `geopoly_overlap` and `geopoly_within` take a time that grows in the worst case with the square of the
  number of the vertices, as in SQLite, and every other function one that grows with the length of its arguments. So
  bind the length of what a stranger may send by the limit on the length of a value.

## What differs from SQLite

- A search that meets a node twice fails, where SQLite gives its rows twice. For the same reason `rtreecheck` can end
  with `Several cells of the tree lead to the same nodes`, where SQLite goes on for longer than anybody waits.
- `rtreecheck` says of a node that is NULL or empty that it is `too small (0 bytes)`, and SQLite that it is out of
  memory. Where the table cannot be read at all, it fails with the extended code of that.
- A table whose shadow table is missing or lacks a column is refused as it is connected, and so is one whose `_node` or
  `_parent` has a column too many. SQLite connects one that has auxiliary columns, and fails later, or leaves the rows
  of `_parent` out without a word. A `sqlite_stat1` without the columns of ANALYZE counts as none here, and keeps SQLite
  from connecting the table.
- No statement of the module takes a shadow table that is a virtual table itself, whatever the settings of the
  connection say, so a file cannot have it run another module. SQLite refuses to connect an R-tree with such a shadow
  table too. Its `rtreecheck` reads the rows of the shadow table and counts them all the same, and where the connection
  had the R-tree open before, a DROP and a RENAME of the R-tree take the shadow table along.
- A node of more than 65,472 bytes is refused, which is the size for the largest page. The module makes no larger one.
- `CREATE VIRTUAL TABLE` reads every argument before it looks at what they say, so a syntax error goes before another
  fault further ahead, such as a name that comes twice.
- A scan that stands on its last row keeps the table from a change like any other, where SQLite can have let go of the
  tree already.
- Behind a change that fails on a damaged tree, `total_changes()` and `last_insert_rowid()` can differ, because SQLite
  still writes the nodes it holds before it undoes them. The rows are the same.
- Behind a row that `OR IGNORE` passed over, SQLite can give the message of that row for a later failure, by damage or
  by a rowid that is no integer.
- The value of a query function is a BLOB outside of MATCH, where SQLite shows NULL.
- A score that is no number stays one where the MATCH of a `geometry` follows, and SQLite makes it 0 there. So the rows
  of a statement with both can come in another order.
- Where the argument of a search is no polygon and the first node is damaged too, the search tells of the argument, and
  SQLite of the damage.
- Near the limit on the length of a value `geopoly_json` and `geopoly_svg` can give a text that SQLite refuses, which
  holds the size of its allocation against the limit: it needs some 30 bytes more than the text has.
- `geopoly_debug` is left out, which does nothing in a usual build of SQLite.

## License

Apache License 2.0, see [LICENSE](LICENSE).
