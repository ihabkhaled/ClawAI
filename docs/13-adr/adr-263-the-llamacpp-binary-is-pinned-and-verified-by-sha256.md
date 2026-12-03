# ADR-263: The llama.cpp binary is pinned, verified by SHA-256, and downloaded from GitHub hosts only

- Status: Accepted (2026-12-03)
- Related: [ADR-261](adr-261-comfyui-weights-are-pinned-to-a-commit-and-verified-by-sha256.md) (same pattern for model weights), [rule 21](../../rules/21-security-and-secrets.md)

## Context

`claw-llamacpp-service` downloads `llama-server`, an executable, extracts it, makes it executable and spawns it. Audit finding EX
(verified): all 12 `BINARY_RELEASES` entries carried a `archiveSha256` of 64 zeros, `maybeVerifyArchive` logged "skipping
verification" and continued, and the `binary_releases` row stored an empty hash. The download followed up to 5 redirects to any
host and had no size cap.

The "dynamic latest release" path (`GET .../releases/latest`) was dead: on 2026-12-03 `releases/latest` of `ggml-org/llama.cpp`
answers tag `v1.1.0` with one asset (`nightly-tag.txt`), because every `bNNNN` build is published as a pre-release. No asset
ever matched, so every install already fell back to the pinned map, which is the path that had no hash.

## Decision

- **Every `BINARY_RELEASES` entry pins the real SHA-256** of its b9095 asset, read from the GitHub Releases API
  (`assets[].digest`, `sha256:<hex>`; llama.cpp publishes no `SHA256SUMS`). Two archives were also downloaded and hashed
  locally: both matched. `binary-resolver.spec.ts` holds the digest table and fails if an entry, its URL or its hash drifts.
- **Fail closed.** A pinned hash that is missing, all zeros or not 64 hex characters stops the install before any download
  (`BinaryInstallError`, code `BINARY_ARCHIVE_HASH_INVALID`). A downloaded archive that does not hash to the pin is refused
  (`BINARY_ARCHIVE_HASH_MISMATCH`) before extract, chmod or spawn; the temp directory is removed. There is no "skip" path.
- **The verified hash is stored** in `binary_releases.archive_sha256` instead of `''`.
- **The dynamic "latest" resolver is removed** (evidence above). Only the pinned release is installed. A new llama.cpp version
  is a deliberate edit of `PINNED_LLAMACPP_VERSION`, every `archiveUrl` and every `archiveSha256` together. The digest from the
  same GitHub API would only protect against a bad transfer, not a bad release; the committed pin is the trust anchor.
  `LLAMACPP_FORCE_PINNED_BINARY` stays in the config schema as a no-op so `.env` files and installers that write it stay valid.
- **Bounded download** (`downloadPinnedArchive`, `common/utilities/binary-download.utility.ts`): redirects are followed by hand,
  at most `BINARY_DOWNLOAD_MAX_REDIRECTS` (5); the first URL and every hop must be `https`, carry no credentials, use the default
  port and be on `github.com`, `objects.githubusercontent.com` or `release-assets.githubusercontent.com` (observed 2026-12-03:
  the release URL answers 302 to `release-assets.githubusercontent.com`). The body is cut off above `BINARY_ARCHIVE_MAX_BYTES`
  (512 MiB; the largest pinned asset is 218 MB) by `content-length` and by bytes streamed. Error messages never carry a redirect
  URL (it holds a signed token).

## Consequences

- Superseded by the addendum below: an existing install is reused only when its stored digest equals the pinned one.
- If GitHub moves its release CDN to another host, installs are refused until the allow-list is extended: a refused install, not
  an unverified one.
- Tests: `binary-installer-integrity.spec.ts` drives `ensureInstalled` with a fake downloader (right hash installs and stores the
  hash; upper-case pin; wrong hash; zero, empty, short and non-hex pins; redirect to another host, a look-alike host, plain http,
  loopback and credentials; endless redirects; oversize by header and by stream; HTTP error; unknown platform), each asserting
  that nothing was extracted, stored or left on disk.

## Addendum 2026-12-03 (independent review RV-W)

- **Reuse needs the verified digest.** Every install made before this ADR was recorded with `archive_sha256 = ''` on tag b9095
  (the old "latest" lookup never succeeded), so "same tag" reused them forever without any check. `ensureInstalled` and the boot
  hydrate now accept the active row only when the tag is the pinned tag and the stored digest equals the pinned digest
  (case-insensitive; an invalid pin never matches an empty digest). A legacy or different-digest row is installed again once
  through the verified path. Cost: each legacy host downloads its archive once (8-218 MB); until it succeeds the host reports no
  binary instead of spawning the unverified one. The extracted binary itself is not re-hashed at boot: the row has no column
  for a binary hash, and none was added.
- **Staged, atomic extraction.** The archive is extracted into a unique `bin/.staging-<uuid>` directory, the binary is located
  only there, and the directory is renamed to `bin/<tag>-<platformKey>` (the binary stays beside its shared libraries); the DB
  path points into it. A failed or partial extract removes the staging directory and records nothing, so a leftover
  `llama-server` can never be picked. The temp download directory is `tmp/binary-<uuid>` (was `Date.now()`).
- **One install at a time.** An in-flight promise makes the boot install and `POST /runtime/update` share one download.
- **A malformed `Location` header** is a typed `BINARY_DOWNLOAD_HOST_NOT_ALLOWED`, not a raw `TypeError`.
- Not done: files an older install left directly in `bin/` are not deleted (a running model may hold them); they are dead weight
  to clear by hand.
