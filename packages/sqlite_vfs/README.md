# @rattlebell/sqlite_vfs

The file system under the port of [SQLite](https://sqlite.org) to Rattle: files, locks on byte ranges, the clock, sleep,
and random bytes behind the traits `Vfs` and `VfsFile`. `LinuxVfs` works on the files of Linux, `MemoryVfs` on files in
memory. Everything above the traits does no IO of its own. Every fault is an `Err`, never a panic, and no error holds a
path or content.

## What is proven

`bell check` proves these claims, which the contracts in `src/` state in the words of `specs/`:

- Every `ByteRange` holds at least one byte and ends at most at 2^63 - 1, the largest offset of Linux.
- `ByteRange::new` returns the range with exactly the start and the length it was given where these two are such a
  range, and `InvalidByteRange` exactly where they are none.
- `start` and `length` return the two numbers, and `end` returns their sum, which never overflows.
- The table of locks that a file of `MemoryVfs` keeps never holds two locks that exclude each other: at each byte one
  handle has an exclusive lock, or any number of handles have shared ones.
- That table refuses a lock exactly where another handle holds one on a byte of the range and one of the two is
  exclusive, and then it stays as it was. A lock it grants, and an unlock, change the bytes of the range for that handle
  alone, so what the handle holds before and after the range stays. The search for a lock of another handle finds one
  exactly where there is one.
- The locks 0 to 7 of `SharedMemory` stand for the bytes 120 to 127 of its file, one each, never for the byte 128, by
  which everybody who uses the memory counts. An empty range of locks, or one past the last, stands for none.
- The bytes that a file of `MemoryVfs` keeps: a read gives those from its offset on, as many as the buffer takes and the
  file has. After a write the file has the bytes written at their offset, zeros in a gap before them, and every other
  byte as it was. A new size cuts the file or adds zeros. No file is longer than 2 GiB, so a write or a new size past
  that fails. Where a handle may write, only one that would make the file longer can fail, and then the file stays as it
  was.
- The path by which `MemoryVfs` finds a file is absolute, and no name in it is empty, `.`, or `..`. So two spellings of
  a path that lead over the same names name one file. A path that leads to the root is an error.
- The walk by which `LinuxVfs` resolves a path keeps to such names too and follows at most 200 symbolic links, so links
  in a circle end.
- None of these functions panics, and each ends. A `#[total]` caller can call the four of `ByteRange`, and
  `VfsError::without_errno`, which are public.

`TracedFile` states what each call does to the trace of a file, which is a demand on whoever implements it. By that a
function over any such file can prove which writes and syncs it makes, and in which order. An `OpenFile` keeps no trace,
so its calls promise nothing by it, and that Linux does what it is asked stays an assumption.

Not proven: every other public function is partial and states no contract, so a `#[total]` caller cannot call it yet.
That holds for `Vfs`, `VfsFile`, and `SharedMemory`. So the claims end at what stands behind the lock around a file in
memory: that its handles have numbers of their own and take turns is no part of them, and neither is that a write below
2 GiB succeeds, since memory can run out. Of `LinuxVfs` nothing is proven but the walk of a path: not what Linux reads,
writes, locks, and answers for a link. The texts that `Display` and `Debug` write are not proven.

## Words for a crash

`specs.file` says what a crash leaves of one file, for the proofs of the packages that write a journal or a log. No
contract here states that a file system keeps to it: it is what such a proof assumes of the system.

- A `File` is its `durable` bytes and the `pending` changes since the last sync, writes and changes of the size in their
  order. `visible` is what a read sees of it, `made` adds a change, and `synced` makes all of them durable. A write past
  the end leaves zeros in the gap.
- `LeftByKill`: a killed program leaves every change it made. A write that the kill cut off stands in `pending` as a
  write of only those bytes that it wrote before the kill, which whoever builds the `File` puts there. These changes
  stay pending, so a power loss after the kill can still take them.
- `LeftByPowerLoss`: each sector of 512 bytes, and the size, took some of the pending changes in their order, each on
  its own. So a write is there, is missing, or is torn between two sectors. The size can also stop inside a change that
  makes the file longer, so a journal can end inside its last record. A byte behind the end of what its sector took can
  be anything.
- `LeftByOrderedPowerLoss`: the same on a device that keeps the order of the changes, which loses the last ones alone.

`specs.traced_file` says the same of a program that runs: its `after` makes such a `File` of a trace.

`specs.Lemmas.Laws` holds what follows. A read after a write gives its bytes, every other byte stays, and a gap reads as
zeros. A file without pending changes keeps every byte. Three laws are on a write that is the only pending change:
inside the file and inside one sector it is there or missing, inside the file and over several sectors it can be torn
between any two, and at the start of an empty file it can end after any of its bytes. What a kill leaves, an ordered
power loss can leave, and what that leaves, any power loss can.

Not in these words: the names in a folder, so neither a new file nor a deleted one; a device whose sectors are larger or
that writes one in part; and a write that harms the bytes beside it.

## Example

```rust
use rattlebell__sqlite_vfs::{ByteRange, LockKind, MemoryVfs, OpenMode, SyncMode, Vfs, VfsError};

fn store(vfs: &dyn Vfs, path: &str, lock: ByteRange, bytes: &[u8]) -> Result<bool, VfsError> {
    let path = vfs.full_path(path)?;
    let mut file = vfs.open(&path, OpenMode::ReadWriteCreate)?;
    if !file.try_lock(lock, LockKind::Exclusive)? {
        return Ok(false);
    }
    file.write_at(bytes, 0)?;
    file.sync(SyncMode::Full)?;
    vfs.sync_directory(&path)?;
    Ok(true)
}

let vfs = MemoryVfs::new(1, 0);
let first_byte = ByteRange::new(0, 1).unwrap();
assert_eq!(store(&vfs, "notes", first_byte, b"hello"), Ok(true));

let mut stored = [0; 5];
let mut file = vfs.open("/notes", OpenMode::ReadOnly).unwrap();
assert_eq!(file.read_at(&mut stored, 0), Ok(5));
assert_eq!(stored, *b"hello");
```

With `&LinuxVfs` in place of `&vfs`, the same function writes a file of Linux.

## API

- `Vfs`, a file system:
  - `full_path(&self, path) -> Result<String, VfsError>`: the absolute path with every symbolic link resolved, also of a
    file that does not exist yet. A path to the root is an error.
  - `open(&self, path, mode: OpenMode) -> Result<OpenFile, VfsError>`: `ReadOnly`, `ReadWrite`, or `ReadWriteCreate`.
  - `open_companion(&self, path, owner_path) -> Result<OpenFile, VfsError>`: opens a file such as a journal, and creates
    a missing one with the permissions of the file at `owner_path`, which must exist.
  - `open_temporary(&self) -> Result<OpenFile, VfsError>`: an empty file that no path names.
  - `size_of(&self, path) -> Result<Option<u64>, VfsError>`: the bytes of the file there, or `None` where none is. It
    opens nothing, so it answers for a file that the user may not read too.
  - `exists`, `delete`, `delete_if_there`, `sync_directory`: each takes a path. A file system has `exists` by its
    `size_of`. For `delete_if_there` a missing file counts as deleted; `sync_directory` syncs the folder that holds the
    path.
  - `fill_random(&self, buffer: &mut [u8])`, `sleep(&self, milliseconds: u64)`.
  - `now_milliseconds(&self) -> i64`: the time of day, which somebody can set. `monotonic_nanoseconds(&self) -> u64`
    never goes back and starts anywhere, so the difference of two answers is how long something took.
- `VfsFile`, an open file: `read_at`, `read_whole_at`, for which a file that ends before the buffer is full is an error,
  `write_at`, `truncate`, `size`, `sync(SyncMode)`, `has_moved`, `try_lock(ByteRange, LockKind)`, `unlock(ByteRange)`,
  `find_lock_elsewhere(ByteRange) -> Result<Option<LockKind>, _>`, the kind of a lock of another handle there. A lock
  belongs to its handle, so two handles of one process lock each other out, and dropping a handle gives up its locks and
  no others.
- `ByteRange::new(start: u64, length: u64) -> Result<ByteRange, InvalidByteRange>`: at least one byte, none past the
  largest offset of Linux, 2^63 - 1. `start`, `length`, and `end`, the offset after the last byte, read it.
- `TracedFile`, for a function that states what it does to a file: `read_at`, `write_at`, `truncate`, `size`, and `sync`
  as `VfsFile` has them, with contracts on a ghost `trace` of the writes, changes of the size, and syncs so far. An
  `OpenFile` is one. It stands apart from `VfsFile`: with contracts on that trait object, a function that takes an
  `OpenFile` and stores it could not be proven any more.
- `OpenFile` is `Box<dyn VfsFile + Send>`, `SharedVfs` is `Arc<dyn Vfs + Send + Sync>`.
- `open_companion_or_read(vfs: &SharedVfs, path, owner_path) -> Result<CompanionFile, VfsError>`: as `open_companion`,
  and a file that is there and that the user may not write is opened for reading alone. `CompanionFile` has the `file` and
  `is_writable`. It holds an open file, so it has no comparison and no `Debug`.
- `SharedMemory`, what the connections to one database share, such as `<database>-shm`. It holds an open file, so it has
  no comparison and no `Debug`.
  - `open(vfs: &SharedVfs, path, owner_path) -> Result<SharedMemory, VfsError>`, over a file, or `open_private()`, memory
    of its own without a file.
  - `attach(&mut self) -> Result<Attendance, VfsError>`: `Attached` once this one counts among those who use the memory,
    `Busy` while somebody empties it, `Unattended` where nobody uses it and this one cannot write. Whoever comes first
    empties it. Until it answered `Attached`, what the memory holds says nothing.
  - `region_count`, `grow_to(region_count: u32)`: the memory has regions of `REGION_LENGTH`, 32768 bytes.
  - `read_at(buffer, offset)`, `write_at(bytes, offset)`: every access takes effect in the order of the calls, for this
    connection and for all others. One of several bytes is no single step.
  - `try_lock(locks: Range<u32>, LockKind) -> Result<bool, VfsError>`, `unlock(Range<u32>)`: the eight locks, 0 to 7.
  - `is_writable`, and `delete(self)`, which takes the file away with the last use of it.
- `LinuxVfs`: a unit struct over the files of Linux, with `Clone`, `Copy`, and `Debug`.
- `MemoryVfs`: files that its clones share, with `Clone` and a `Debug` that shows no content. It holds shared state, so
  it has no comparison.
  - `MemoryVfs::new(seed: u64, now_milliseconds: i64) -> MemoryVfs`: the random bytes repeat for the same seed, and
    both clocks stand until `sleep` moves them on, without a wait.
  - `MemoryVfs::with_clock_of(system: SharedVfs) -> MemoryVfs`: the clocks, the random bytes, and `sleep` are those of
    `system`, such as `LinuxVfs`, and no file is. So several threads can share it, and one that sleeps keeps no other one
    from the files. The files go with the last clone and the last file that is open.
  - `MemoryVfs::open_unnamed() -> OpenFile`: an empty file in memory that no path names and no other handle shares.
- `VfsError { operation, kind, errno }`, `VfsOperation`, `VfsErrorKind`, `OpenMode`, `SyncMode`, `LockKind`,
  `Attendance`, `ByteRange`, `InvalidByteRange`, a unit struct, and `LinuxVfs` have the lawful `Eq`, `Ord`, and `Hash`;
  the two errors have `Display`.
- `VfsError::with_errno(operation, kind, errno: i32)` and `VfsError::without_errno(operation, kind)`: the error that a
  file system of a program gives.
- `VfsErrorKind::is_refusal(self) -> bool`: whether the user has not the rights that the call takes, which is
  `PermissionDenied` or `ReadOnly`, a file system without writes.

## Memory that processes share

SQLite maps the file `<database>-shm` into each process and reads and writes it by plain loads and stores with memory
barriers. A package of Rattle cannot do that. Checked with the compiler this repository pins:

- An own system call or intrinsic, such as `mmap`, is refused: "only `core`, `alloc`, `os` and `std` can declare this".
  `std` has no call that maps a file.
- A package that calls through `extern "C"` is built, but the verified build calls it uncheckable, since "it calls
  functions of another language". The language has no volatile access.
- The atomics and `fence` of `std::sync::atomic` work.

`SharedMemory` therefore reads and writes the file by position, with a fence around each access. On a local file system of
Linux these calls and a shared mapping of the same file reach the same pages of the page cache, so both sides see each
other's writes at once. That was tried with a program in C on a mapping of the file beside one in Rattle on this way, both
at full speed, on ext4 and on tmpfs with Linux 6.18 on x86-64:

- The header of a WAL index, written as two copies with a checksum: no copy with a wrong checksum passed for a whole one,
  and no change count went back, in either direction.
- Words of 4 bytes: none was seen half written in 250 million reads by the program in C and 5 million by the one in
  Rattle.
- A store on each side followed by a load of what the other one stored: never did both miss the store of the other, in
  about 2 million rounds that overlapped.

A read of 136 bytes takes about 0.2 microseconds, and so does a write, where a mapping needs a few nanoseconds.

What the kernel promises for an access of several bytes is less than what was seen: another access can come between any
two bytes. Whoever writes a value that a program with the C library reads without a checksum has to write it so that each
state between is harmless.

## Assumptions and limits

- `LinuxVfs` runs on Linux alone, on x86-64.
- Paths are UTF-8. `full_path` refuses a path that leads through a folder or a link of another encoding, and more than
  200 symbolic links.
- `open` and `open_companion` refuse a symbolic link at the end of a path, as SQLite does, so give them what
  `full_path` gave.
- A write is assumed to leave the bytes beside it whole on a power loss, whatever sectors the device has, as SQLite
  assumes it (`SQLITE_IOCAP_POWERSAFE_OVERWRITE`). No file tells the size of its sectors.
- The locks of `LinuxVfs` are open file description locks. They work between processes and together with the locks
  a program with the C library of SQLite takes. Unlike those, they outlive the close of another handle of the same file
  in the same process.
- One process must not open one database both by this package and by the C library of SQLite. The locks of the C library
  belong to the process, and Linux drops all of them on a file as soon as the process closes any descriptor of it, also
  one of this package. Different processes may use the two on one database at the same time.
- A network file system may keep locks on one machine alone, lose them with its connection, or show a write late.
  Nothing here notices that, so a database that more than one process opens belongs on a local disk. The same holds for
  `SharedMemory`, which needs a file system whose files and mappings share the page cache.
- An empty file exists for `exists`, while `unixAccess` of SQLite takes it as missing; a caller that needs that asks
  `size_of`. What is no file, such as a folder, has at least one byte there, since SQLite counts it as there. A name too
  long for the file system gives `Ok(None)`, since no file can have it.
- `sync_directory` of `LinuxVfs` passes over a folder the user may not open for reading with `Ok(())`, as SQLite does:
  a commit there goes on without a sync of the folder. A sync that fails is an error.
- A new file has the mode 0644 before the umask. A file of `open_companion` has the permission bits of its owner file
  whatever the umask, and for the superuser its owner and group; a file system that refuses such a change keeps its own.
- A temporary file goes to the first folder that takes it of `SQLITE_TMPDIR`, `TMPDIR`, `/var/tmp`, `/usr/tmp`, `/tmp`,
  and the working folder, with the mode 0600, and loses its name at once.
- A file of `MemoryVfs` holds at most 2 GiB and takes memory for every byte, also of a gap. A write past that is
  `VfsErrorKind::NoSpace`. It has no permissions and no links, every folder exists, and relative paths start at `/`.

## License

Apache License 2.0, see [LICENSE](LICENSE).
