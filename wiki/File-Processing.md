# File Processing

File behavior is split across two services, an isolated conversion worker, and chat/frontend attachment surfaces.

## File service

- `files`
- `health`

## Conversion worker

- `claw-convert-worker` opens users' existing files with ffmpeg, qpdf, poppler, tesseract and 7-Zip, in a container with no secret, database or internet. Only the file service calls it.

## File-generation service

- `file-generation`
- `health`

The architecture covers upload validation, storage, extraction/chunking/retrieval, attachment-to-message binding, viewer surfaces and generated/downloadable artifacts.

Sources: [docs/FILE_SUPPORT_ARCHITECTURE.md](https://github.com/ihabkhaled/ClawAI/blob/main/docs/FILE_SUPPORT_ARCHITECTURE.md) · [rules/42-attachment-understanding.md](https://github.com/ihabkhaled/ClawAI/blob/main/rules/42-attachment-understanding.md) · [[File service|Service-claw-file-service]] · [[File generation service|Service-claw-file-generation-service]].

The file studio (convert, edit, trim, merge, zip, read a scan, send or delete a file, all from a short chat request): [architecture](https://github.com/ihabkhaled/ClawAI/blob/main/docs/03-architecture/file-studio-architecture.md) · [conversion worker guide](https://github.com/ihabkhaled/ClawAI/blob/main/docs/04-backend/service-guide-convert-worker.md) · [runbook](https://github.com/ihabkhaled/ClawAI/blob/main/docs/11-runbooks/runbook-convert-worker.md) · [ADR-317 to ADR-322](https://github.com/ihabkhaled/ClawAI/blob/main/docs/13-adr/adr-index.md) · [skill: add an engine or format](https://github.com/ihabkhaled/ClawAI/blob/main/skills/add-a-file-engine-or-format.md).
