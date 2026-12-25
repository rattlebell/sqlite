# Changelog

What changed for a user of `rattlebell__sqlite_vfs` in each release, the newest first.

## 0.2.0

### Breaking changes

- tell a time that never goes back (#52)
  - `Vfs` has the new method `monotonic_nanoseconds`, the time since a start of its own, for how long something takes. A
    file system of a program has to add it. `MemoryVfs` moves both of its clocks by `sleep` alone.
  - `VfsFile::sector_size` is gone. It answered 512 for every file, and a write is assumed to leave the bytes beside it
    whole on a power loss, as before.

## 0.1.0

### Features

- add the package rattlebell__sqlite_vfs (#2)
