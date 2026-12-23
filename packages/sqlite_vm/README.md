# @rattlebell/sqlite_vm

What a statement of [SQLite 3](https://sqlite.org) computes with, for Rattle: the values of SQL with their affinities,
conversions, comparisons, and operators, and a sorter of records that goes to a temporary file. The programs a statement
becomes and the machine that runs them are not part of it yet.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

## Example

```rust
use std::sync::Arc;

use rattlebell__sqlite_format::{
    encode_record, Collation, KeyColumn, KeyOrder, RecordReader, SchemaFormat, SortDirection, TextEncoding, Value,
    ValueRef,
};
use rattlebell__sqlite_vfs::LinuxVfs;
use rattlebell__sqlite_vm::{BinaryOperator, Sorter, SorterError, SorterSettings, ValueTooLong};

/// The quotients of `dividend` by each divisor, in descending order.
fn sorted_quotients(dividend: i64, divisors: &[ValueRef<'_>]) -> Result<Vec<Value>, SorterError> {
    let encoding = TextEncoding::Utf8;
    let column = KeyColumn { collation: Collation::Binary, direction: SortDirection::Descending };
    let order = KeyOrder::new(vec![column], encoding);
    let mut sorter = Sorter::new(Arc::new(LinuxVfs), order, SorterSettings::default());

    for divisor in divisors {
        let quotient: Result<Value, ValueTooLong> =
            BinaryOperator::Divide.apply(ValueRef::Integer(dividend), *divisor, encoding, 1000);
        let quotient = quotient.expect("only a text that || makes can be too long");
        sorter.insert(encode_record(&[quotient.as_value_ref()], SchemaFormat::new(4).unwrap()))?;
    }

    let mut quotients = Vec::new();
    let mut is_on_record = sorter.sort()?;
    while is_on_record {
        let record = sorter.record().expect("the sorter stands on a record");
        quotients.extend(RecordReader::new(record).map(|value| value.unwrap().to_value()));
        is_on_record = sorter.next()?;
    }
    Ok(quotients)
}

let divisors = [ValueRef::Integer(2), ValueRef::Text(b"0.5"), ValueRef::Integer(0)];
let expected = [Value::Real(14.0), Value::Integer(3), Value::Null];
assert_eq!(sorted_quotients(7, &divisors).unwrap(), expected);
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

Sorting: `Sorter::new(vfs, order: KeyOrder, SorterSettings)`, then `insert` for each record, `sort`, and `next` with
`record`. It is stable. Past `SorterSettings::memory_limit` it writes sorted runs to one temporary file.

Every public type has the lawful `Eq`, `Ord`, and `Hash`, but for these. `Number` and `RealText` hold an `f64`, so they
have the loose `PartialEq` alone. `ValueOrder` and `Sorter` hold a collation, and the sorter an open file, so they have
no comparison.

## Assumptions and limits

- A NaN is NULL everywhere, as SQLite stores none.
- `parse_real` takes about the first 19 digits into account, as `sqlite3AtoF`, so the last bit can differ from the
  nearest real, exactly where that of SQLite does.
- A sorter that failed on its temporary file has given up its records: each call answers the same error until `clear`.
- `LIKE` and `GLOB` are functions and stand with them, in a later package.
- Not there either: sorter threads, `NULLS LAST` as a flag of a key, and a conversion of whole texts between encodings.

## License

Apache License 2.0, see [LICENSE](LICENSE).
