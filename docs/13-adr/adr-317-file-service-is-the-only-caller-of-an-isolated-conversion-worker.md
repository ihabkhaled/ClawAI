# ADR-317: file-service is the only caller of an isolated conversion worker

- Status: Accepted
- Date: 2026-12-22

## Context

Users ask chat to convert, edit, merge, trim, unlock, read (OCR) and pack files they already have. That needs real
programs: ffmpeg, qpdf, poppler, tesseract, 7-Zip, sharp. Such decoders parse hostile bytes in native code, so
they are the part of the stack most likely to be broken into. The production server has about 4 GB of free memory, and
the owner decided on 2026-12-22 to add none.

file-service already owns the bytes, the owner checks, the scan ([rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md))
and the storage. It also holds the database password and the storage volume, so the programs must not run inside it.

## Decision

- **A separate container, `claw-convert-worker`, runs the programs.** It has no secret, no database, no message bus, no
  internet and no published port. It runs as user 1001 on a read-only disk, with hard limits on memory, CPU and
  processes, and `/tmp` is wiped after each job.
- **One network, two members.** `claw-convert-link` is internal and joins the worker and file-service only. There is no
  token: the network is the access control, so nothing else may ever join it.
- **file-service is the only caller.** It checks the owner, scans every input, sends the bytes, scans and verifies every
  output, stores it, and records its origin. chat-service asks file-service (`POST /api/v1/internal/files/transform`) and
  never knows the worker's address. No other service gets a second path.
- **One process per job.** A crash, a hang or a memory leak ends that process, not the worker.
- **Settings travel with the job.** The worker reads no database, so file-service hosts `convert.*` and `office-edit.*`
  and puts the values in each job's header ([rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md)).
- **Passwords** go in the job header, reach a program through a 0600 file or its standard input, never a command line,
  and are never logged or stored.
- **An output is checked twice.** The worker checks its own result; file-service runs `@claw/shared-output-verify`
  (right type, opens, not empty, close to the source) before it stores anything. A file is claimed only after that.
- **What is lost is said.** A lossy conversion is delivered with a loss note. A refused one gives a code and, for a
  limit, the number.
- **Small media only.** One media job at a time, video up to 60 s, 25 MB and 720p, audio up to 5 minutes and 15 MB, 120 s
  a job. All are admin settings.

## Options not taken

- **Run the programs in file-service.** One decoder bug would reach the database, the secrets and every user's files.
- **Let chat-service call the worker.** Two callers mean two places that must scan, check the owner and store.
- **Pass storage paths instead of bytes.** The worker would need the storage volume, which holds every user's files.
- **A paid conversion API.** Users' files would leave the server.

## Consequences

- Bytes are copied over the link twice. The size limits keep that small.
- RAR files are opened, never written: no free program writes them. The other archive types go both ways.
- Office files are edited in place (words, cells, slides) but not converted to PDF with their layout. That needs
  LibreOffice and more memory than the server has. Running a user's code and removing a picture's background are not
  built either.
- Opening an uploaded archive with a password and packing it again stays where
  [ADR-312](adr-312-archives-are-opened-and-re-packed-by-the-server-never-by-a-model.md) put it.
- A worker that is down makes file-service `degraded`, never `down`: uploads and downloads keep working.
- The worker starts before file-service in a deployment. Adding the network is safe; renaming one is what took the site
  down on 2026-12-11.
- Guide: [service-guide-convert-worker](../04-backend/service-guide-convert-worker.md).
