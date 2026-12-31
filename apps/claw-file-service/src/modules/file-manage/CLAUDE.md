# file-manage: search and delete my files from chat

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Service-token routes under `internal/file-manage` (chat-service only): `search`, `delete-preview`, `delete-confirm`.

- **Owner-checked.** `userId` is the authenticated turn's. One id that is not theirs makes the whole request 404.
- **Delete is two steps.** `delete-preview` lists what will go (with the count of files extracted from an archive) and
  gives a single-use token (Redis, `file.manage.confirmTtlSeconds`). `delete-confirm` deletes only those files, through
  `FilesService.deleteFile`. Chat must call confirm only after the user said yes to that list.
- **Never bulk by guess.** Targets are picked ids or one name. A name matching several files answers `CHOOSE` with no
  token. There is no "delete all" and no delete by kind or date.
- **Names are compared folded** (`foldFileName`): any space is one plain space, invisible characters are ignored, on both
  sides. The database filter only narrows (each word on its own, or any name with a hidden character).
- **Search** matches the file name (literally, any language), kind and upload date. It does not search file contents.
- Settings: `file.manage.*` (`settings/file-manage.settings.ts`). Reply texts: `constants/file-manage-translations.ts`.
