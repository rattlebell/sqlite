# @rattlebell/sqlite_rtree

The [R-tree of SQLite 3](https://sqlite.org/rtree.html), for Rattle: tables of boxes in 1 to 5 dimensions that find what
overlaps a box without a look at every row. The tables are modules of `sqlite_vm`, and their trees have the format of
SQLite byte for byte, so each of the two reads and changes what the other wrote. The functions of
[Geopoly](https://sqlite.org/geopoly.html) over polygons join the registry of `sqlite_functions`.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## API

- `register(&mut FunctionRegistry)` adds each function as one of `Origin::BuiltIn`: `geopoly_area`, `geopoly_bbox`,
  `geopoly_blob`, `geopoly_ccw`, `geopoly_contains_point`, `geopoly_json`, `geopoly_overlap`, `geopoly_regular`,
  `geopoly_svg`, `geopoly_within`, `geopoly_xform`, and the aggregate `geopoly_group_bbox`, which is for a group alone
  and not for a window.

## The polygons

- **A polygon goes in as a text of JSON or as a blob** and comes out as SQLite writes it, bit for bit. Its coordinates
  are reals of 32 bits. The blob has the lowest byte of each first, as SQLite has it on a processor of x86 or ARM, and
  one with the highest byte first is read too.
- **What is no polygon is NULL**, never an error: a text whose last vertex is not the first one again or that has fewer
  than 3 others, or a blob of another length than its first 4 bytes say. A blob has at most 16777215 vertices, and a
  text as many with the one that closes it.
- **The text need not be JSON to the last byte.** As in SQLite, `[[,1],[e5,2],[3,3],[0,1]]` has two coordinates that
  count as 0, and an array may end without its bracket behind a comma, so `[[0,0],[1,0],[1,1],[0,0,]` is a triangle.
- **`geopoly_within(P1,P2)`** is 1 where P1 lies within P2 and 2 where they are the same, as the code of SQLite has it.
- **A polygon whose edges cross** has relations that follow from the steps of SQLite and not from its area: it can
  overlap itself with 1 in place of 4.
- **Time.** `geopoly_overlap` and `geopoly_within` take a time that grows in the worst case with the square of the
  number of the vertices, as in SQLite, and every other function one that grows with the length of its arguments. So
  bind the length of what a stranger may send by the limit on the length of a value.
- **Near that limit** `geopoly_json` and `geopoly_svg` can give a text that SQLite refuses, which holds the size of its
  allocation against the limit: it needs some 30 bytes more than the text has.

## Left out

- `geopoly_debug`, which does nothing in a usual build of SQLite.

## License

Apache License 2.0, see [LICENSE](LICENSE).
