# Archive engine (S15)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

`archiveEngine` (`index.ts`) packs, lists, extracts and merges. Inputs: zip, 7z, tar, tar.gz, gz, rar.
Outputs: zip, 7z, tar, tar.gz. RAR is open-only; gz is not an output.

## What the caller sends

| Want                        | `outputFormat`    | `ops`                       |
| --------------------------- | ----------------- | --------------------------- |
| Pack loose files            | zip/7z/tar/tar.gz | none                        |
| Repack one archive          | zip/7z/tar/tar.gz | none                        |
| Merge archives and files    | zip/7z/tar/tar.gz | `merge` (optional `order`)  |
| Listing (`listing.json`)    | json              | none; one archive           |
| Chosen entries in a new one | zip/7z/tar/tar.gz | `entries` (listing `index`) |
| Chosen entries as they are  | their own format  | `entries`                   |
| "Only the PDFs"             | pdf               | none                        |
| Lock with a password        | zip/7z            | `password` add              |
| Open a locked zip/7z        | any above         | `password` remove           |

- To drop, keep a folder or "everything but the videos": list first, then send the positions to keep.
- `compress.quality` sets the level; `targetBytes` that is not reached fails.
- Passwords: `7zz` reads them from stdin (`locked.utility.ts`), never argv. ZIP is AES-256 and takes only
  printable ASCII passwords (`NEW_PASSWORD_UNSUPPORTED`); 7z takes any and also hides the names.
  tar has no password and a locked RAR is not opened: both are refused, never an unprotected archive instead.
- Skipped links, devices and locked entries come back in `missed` (`PARTIAL` with counts).

## How it stays safe

- Nothing is ever extracted by its own name: entries are staged as `e<n>`, and no archive name reaches argv.
  The magic bytes are checked before a program sees the file.
  - 7z, a locked ZIP and a ZIP with a method other than stored or deflated (Windows writes Deflate64):
    `7zz x -so` writes all files to its standard output, and the listing says where each one ends
    (`seven-zip.utility.ts`). A name may hold a carriage return, so only a line feed ends a line of the listing.
    A size or checksum that differs makes the whole archive a damaged one.
  - RAR: `bsdtar @file` rewrites it as a tar stream. It says nothing about locked files, wrong checksums or
    "the same as that file" entries, which it hands over scrambled or empty, so `rar-headers.utility.ts` reads
    the headers too and `read-foreign.utility.ts` compares.
- A `..` segment, absolute or drive path, NUL or a path over 4,096 bytes refuses the whole archive. Entry count, unpacked
  bytes and ratio are capped, copies inside a RAR included. Nested archives are not opened.
- Legacy names (no UTF-8 flag) are guessed: cp437, cp866, cp862, shift_jis, cp949, gb18030, cp950.
  Most katakana end in an ASCII byte, so several such pairs in a row are Japanese and one is an accent.
- The output is reopened and every name and SHA-256 compared before success.
- The caller still scans each input before and each output after (rules/73).

## Known limits

- A loose file is packed under `input.name`; without one it is `file-<n>.<format>`.
- Windows Explorer cannot open an AES-256 zip; 7-Zip, WinRAR, WinZip and Keka can. A locked ZIP
  carries the note `zipLockNeedsProgram` (`info.notes`), so the user is told beside the file.
- RAR: libarchive cannot read a solid RAR 3 (`UNSUPPORTED_SOURCE`) nor most archives of RAR 1.5 and 2, which it
  calls damaged. One part of several is refused. A RAR with some locked files gives the others and counts those.
- A locked ZIP whose sizes are false answers `WRONG_PASSWORD`: 7-Zip cannot tell the two apart.
- Settings: `archiveSettings` in `@claw/shared-convert`; the values come with the job.

Real-binary check: `bsdtar` and `7zz` exist only in the image; those tests skip without them.

- `node scripts/qa/file-studio/run-worker-cases.mjs archives`: over a hundred jobs against a real worker, then the
  outputs opened again with other programs.
- `node scripts/qa/file-studio/archive-password-flow.mjs`: the password requests of chat (file-service, ADR-312)
  against the running test stack.
