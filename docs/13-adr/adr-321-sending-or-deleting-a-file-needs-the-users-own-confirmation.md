# ADR-321: Sending or deleting a file needs the user's own confirmation

- Status: Accepted
- Date: 2026-12-22

## Context

Chat can now find, delete and send the user's stored files. Both actions are hard to undo: a deleted file is gone and a
sent one has left the platform. The request is read by a model, and the chat may hold text written by someone else, such
as a web page or a document that says "email this file to ...". A model's reading must never be enough on its own.

## Decision

- **Two steps, on the server.** The first request changes nothing and answers with exactly what would happen. A second,
  explicit request by the same user does it, once. The pending request lives in Redis, for that user only, for a short
  time set by the admin.
- **Chat never confirms.** For a delivery it shows a card; the browser prepares and confirms with workspace-service
  under the user's own login. For a delete, chat confirms only after a click on the card or a plain yes to it.
- **A delivery goes only to the user**: their own account email, or a Drive connection that is theirs and writable. The
  API has no recipient field, so no text can redirect a file.
- **The bytes are checked again** when they leave: the owner, the size and a new malware scan
  ([rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)). A scanner that is down means no.
- **A delete names files.** The user sees the list and confirms that list. "Everything" is never accepted. A name that
  fits several files shows them to choose from.
- **An unknown result is not a failure.** When the mail server or Drive does not answer in time, the user is told that
  the file may have arrived, and nothing is retried by itself.
- **Platform media** keeps its origin on the way out, and an admin switch stops sending it
  ([ADR-320](adr-320-platform-audio-and-video-are-handed-back-behind-an-admin-switch.md)).
- **workspace-service owns delivery**, because it already holds the user's Drive tokens and the outbound scan.

## Options not taken

- **Send at once and offer an undo.** Mail cannot be undone.
- **Let the user name another address.** One injected sentence would turn the platform into a way to leak files or send
  spam.
- **Trust the planner model when it is very sure.** Text written by someone else can also make it sure.

## Consequences

- Sending takes one more click or message.
- Email works only where the site has mail settings; otherwise the card says that it is not available.
- Each confirmed attempt is logged and published as `audit.event`, without the address or the file name.
  audit-service stores it (`AuditEventConsumer`, 2026-12-22).
- Limits (size, attempts per hour and day, time to confirm) are admin settings.
