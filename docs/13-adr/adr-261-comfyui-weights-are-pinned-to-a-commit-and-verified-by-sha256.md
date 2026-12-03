# ADR-261: ComfyUI weights are pinned to a commit and verified by SHA-256

- Status: Accepted (2026-12-03)
- Related: [ADR-245](adr-245-pinned-outbound-requests.md) (every hop of a redirect goes through `pinnedFetch`)

## Context

The image-generation catalog entries (`sdxl-base`, `sdxl-turbo`, `sd-1.5`, `sd-3.5-large`, `flux.1-schnell`) are installed by
`ComfyUIRuntimeAdapter.pullModel`, which downloads a `.safetensors` file straight into the shared `comfyui-models-data` volume.
Audit finding EX (verified): the URLs ended in `/resolve/main/<file>`, nothing checked the bytes, and `fetch` followed every
redirect, so a branch that moves, a repository that is swapped, a corrupted transfer or a wrong redirect target would be
installed without a word. The files are a data format (not code), so the risk is a swapped or corrupt model, not code
execution; it is still an unverified supply chain for the largest files the platform fetches. Model pulls through Ollama are
a different path: the Ollama daemon verifies layer digests itself, and this service sends no `insecure` flag.

## Decision

- **Every registry entry is pinned.** `url` names a full 40-hex commit revision (`/resolve/<commit>/<file>`), never `main`.
  The descriptor carries `sha256` (the Hugging Face LFS object id) and `sizeBytes` (the LFS size), read from
  `GET /api/models/<repo>/tree/<commit>?recursive=true` and confirmed against `X-Linked-ETag` / `X-Linked-Size` on a HEAD of
  the resolve URL. A hash is never typed from memory. Three repositories had been renamed on Hugging Face
  (`runwayml/stable-diffusion-v1-5`, `Comfy-Org/stable-diffusion-3.5-fp8`, `Comfy-Org/flux1-schnell`); the entries now name the
  canonical repositories, so the pin does not depend on a repository redirect.
- **Fail closed.** Before any request, `assertDescriptorIsPinned` refuses an entry whose `sha256` is not 64 lowercase hex or
  whose size is not a positive integer. An entry that cannot be pinned is not added to the registry; it is never installed
  unverified.
- **The bytes are hashed as they stream** (`streamVerifiedToFile`): a byte counter and SHA-256 sit between the response and the
  `.partial` file. A body longer than `sizeBytes` + `COMFYUI_DOWNLOAD_SIZE_TOLERANCE_BYTES` (1 MiB) is cut off. A size or
  digest mismatch, or any stream error, deletes the partial file and throws; only a verified file is renamed into place.
- **Redirects are followed by hand, each hop checked** (`fetchWeightsFollowingAllowedRedirects`): at most
  `COMFYUI_DOWNLOAD_MAX_REDIRECTS` (5) hops, each through `pinnedFetch` with `redirect: 'manual'`, and each target must pass
  `isComfyUIDownloadUrlAllowed`: `https`, no credentials, default port, and `huggingface.co` or a subdomain of `huggingface.co`
  or `hf.co`. Observed on 2026-12-03: the resolve URL answers 302 to `us.aws.cdn.hf.co` (Xet bridge). Older names
  (`cdn-lfs*.huggingface.co`, `cas-bridge.xethub.hf.co`) fall under the same suffix rule. Any other host, a bare IP,
  `localhost` and look-alikes (`huggingface.co.evil.test`) are refused before they are called.
- **No retry here.** One attempt; the pull job reports the failure. Nothing loops.

## Consequences

- Moving an entry to a newer revision is a deliberate edit of `url`, `sha256` and `sizeBytes` together, re-verified the same
  way (recipe in `comfyui-downloads.constants.ts`).
- If Hugging Face moves its CDN to a domain outside `huggingface.co` / `hf.co`, installs are refused until the suffix list in
  `comfyui.constants.ts` is extended: a refused install, never an unverified one.
- A weight file that already exists at the target path is skipped as "already present" only when its size equals the pinned
  size (see the addendum below); a file of the right size is not hashed.
- Tests: `comfyui-runtime.adapter.download.spec.ts` drives `pullModel` over a real loopback HTTP server (right hash installs,
  wrong hash, truncated, oversize, redirect to another host, redirect loop, HTTP error, unpinned entry) and
  `comfyui-downloads.constants.spec.ts` checks every entry is pinned and the host rule.

## Addendum 2026-12-03 (independent review RV-W)

- **Two pulls of one file could install a damaged file.** Both wrote `<file>.partial`; the second open truncated the first
  writer's file, and the first, having hashed its own stream, renamed the damaged file into place. Now: the temp file is
  `<file>.<random uuid>.partial`, its size on disk must equal the pinned size before the rename, and a per-target in-flight map
  in `ComfyUIRuntimeAdapter.pullModel` makes a second pull of the same file join the first one's result (one download). The
  catalog start in `OllamaManager.pullModelFromCatalog` joins a start in progress by model name, so the active-job check and
  the job insert are no longer two racing calls. Both maps are in memory, correct for the single replica this service runs; a
  second replica needs a database or volume lock.
- **"Already present" required only a non-empty file**, so an old unverified `resolve/main` download counted as installed.
  It now requires `size === sizeBytes` (O(1)); any other size is downloaded again through the verified path. A file of the
  right size and wrong bytes is still accepted: hashing a 17 GB file on every pull was judged too costly.
- **Disk.** Before a download, free space on the target volume (`statfs`) must cover the pinned size plus 1 GiB, else a typed
  `InsufficientDiskSpaceException` (507) is thrown and nothing is requested. At pull start, `<file>.*.partial` files of that
  target older than one day are deleted.
