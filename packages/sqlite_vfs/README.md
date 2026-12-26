# @rattlebell/sqlite_vfs

The file system under the port of [SQLite](https://sqlite.org) to Rattle: files, locks on byte ranges, the clock, sleep,
and random bytes behind the traits `Vfs` and `VfsFile`. `LinuxVfs` works on the files of Linux, `MemoryVfs` on files in
memory. Everything above the traits does no IO of its own. Every fault is an `Err`, never a panic, and no error holds a
path or content.

Built without proofs so far: its functions are partial, so a `#[total]` caller cannot call them yet.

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
  - `delete`, `exists`, `sync_directory`: each takes a path; `sync_directory` syncs the folder that holds it.
  - `fill_random(&self, buffer: &mut [u8])`, `sleep(&self, milliseconds: u64)`.
  - `now_milliseconds(&self) -> i64`: the time of day, which somebody can set. `monotonic_nanoseconds(&self) -> u64`
    never goes back and starts anywhere, so the difference of two answers is how long something took.
- `VfsFile`, an open file: `read_at`, `write_at`, `truncate`, `size`, `sync(SyncMode)`, `has_moved`,
  `try_lock(ByteRange, LockKind)`, `unlock(ByteRange)`, `is_locked_elsewhere(ByteRange)`. A lock belongs to its handle,
  so two handles of one process lock each other out, and dropping a handle gives up its locks and no others.
- `ByteRange::new(start: u64, length: u64) -> Result<ByteRange, InvalidByteRange>`: at least one byte, none past the
  largest offset of Linux, 2^63 - 1. `start`, `length`, and `end`, the offset after the last byte, read it.
- `OpenFile` is `Box<dyn VfsFile + Send>`, `SharedVfs` is `Arc<dyn Vfs + Send + Sync>`.
- `LinuxVfs`: a unit struct over the files of Linux, with `Clone`, `Copy`, and `Debug`.
- `MemoryVfs`: files that its clones share, with `Clone` and a `Debug` that shows no content. It holds shared state, so
  it has no comparison.
  - `MemoryVfs::new(seed: u64, now_milliseconds: i64) -> MemoryVfs`: the random bytes repeat for the same seed, and
    both clocks stand until `sleep` moves them on, without a wait.
  - `MemoryVfs::open_unnamed() -> OpenFile`: an empty file in memory that no path names and no other handle shares.
- `VfsError { operation, kind, errno }`, `VfsOperation`, `VfsErrorKind`, `OpenMode`, `SyncMode`, `LockKind`,
  `ByteRange`, `InvalidByteRange`, a unit struct, and `LinuxVfs` have the lawful `Eq`, `Ord`, and `Hash`; the two errors
  have `Display`.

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
- A network file system may keep locks on one machine alone, lose them with its connection, or show a write late.
  Nothing here notices that, so a database that more than one process opens belongs on a local disk.
- An empty file exists for `exists`, while `unixAccess` of SQLite takes it as missing; a caller that needs that asks for
  the size. A name too long for the file system gives `Ok(false)`, since no file can have it.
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
