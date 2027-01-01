# Changelog

What changed for a user of `rattlebell__sqlite_vfs` in each release, the newest first.

## 0.2.1

### Features

- prove the file in memory and the path walk (#130)
- prove that no two locks exclude each other (#129)
- say what a crash leaves of a file (#128)
- prove what a range of bytes is (#121)

## 0.2.0

### Breaking changes

- share the log between connections (#79)
  - `VfsFile::find_lock_elsewhere` is in the place of `is_locked_elsewhere` and answers the kind of the lock. A file of a
    program has to change with it.
  - `SharedMemory` is the memory that several connections and processes share over a file such as `<database>-shm`, with
    its eight locks, together with programs that use the C library of SQLite.
  - `open_companion_or_read` opens a file beside a database for reading alone where the user may not write it.
  - `Vfs::delete_if_there` takes a missing file as deleted, and `VfsFile::read_whole_at` a file that ends too early as an
    error. A file system of a program has both without a change.
- tell a time that never goes back (#52)
  - `Vfs` has the new method `monotonic_nanoseconds`, the time since a start of its own, for how long something takes. A
    file system of a program has to add it. `MemoryVfs` moves both of its clocks by `sleep` alone.
  - `VfsFile::sector_size` is gone. It answered 512 for every file, and a write is assumed to leave the bytes beside it
    whole on a power loss, as before.
- tell the size of a file that nobody has to open (#92)
  - `Vfs` has the new method `size_of`, the bytes of the file at a path, or `None` where none is. A file system of a
    program has to add it in the place of `exists`, which it has by that now.
- let the error grow without breaking a file system (#100)
  - `VfsError`, `VfsErrorKind`, and `VfsOperation` are `#[non_exhaustive]`: a `match` over one of the enums needs an arm
    for the rest, and a file system of a program makes its error by `VfsError::without_errno` or the new
    `VfsError::with_errno`.

### Features

- tell a want of rights from other failures (#92)
  - `VfsErrorKind::is_refusal` is `true` for `PermissionDenied` and `ReadOnly`.
- open a file in memory that no path names (#71)
  - `MemoryVfs::open_unnamed` gives one without a file system beside it, for who keeps in memory what others put into
    `Vfs::open_temporary`.
- give files in memory the clock of another file system (#95)
  - `MemoryVfs::with_clock_of` takes the time, the random bytes, and the sleep from another file system, such as
    `LinuxVfs`, where those of `MemoryVfs::new` repeat.

### Fixes

- refuse a symbolic link on a Mac too (#107)

## 0.1.0

### Features

- add the package rattlebell__sqlite_vfs (#2)
