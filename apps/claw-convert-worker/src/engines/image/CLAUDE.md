# Image engine (slice S16)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Exact operations on the user's own picture. No model, no network, no redrawing.

| In                                | Out                                                           |
| --------------------------------- | ------------------------------------------------------------- |
| png, jpg, webp, gif, tiff         | png, jpg, webp, gif, tiff, bmp                                |
| bmp (ffmpeg), heic (heif-convert) | the same; HEIC is never written                               |
| svg                               | the same rasters, or a checked svg                            |
| any picture above                 | ico (16/32/48), zip (favicon and app icon set), pdf           |
| txt                               | QR code as png, jpg or svg; the text is encoded byte for byte |

Ops, applied in the order given: resize, crop, rotate, compress (quality or target bytes), metadata
(keep), merge (page order for pdf), watermark (the user's words, pale, along the diagonal of every frame).

- Location and device metadata are removed unless `metadata.keep`. Colour profile and provenance
  (AI source type, credit, rights) stay. EXIF orientation is applied to the pixels. A TIFF, GIF or
  BMP written here cannot hold camera data: asked to keep it, the job reports METADATA as lost.
- The bytes pick the decoder, never the file's label: a JPEG called .png is read as a JPEG.
- GIF and PDF carry no colour profile, so wide-gamut pixels are converted to sRGB first.
- "Smaller" with no number never returns a bigger file: it tries medium, then low, then refuses with
  the smallest size reached. A GIF has 256 or 16 colours, nothing between (a limit of sharp).
- SVG is refused, not repaired, when it has a DTD, a script, a handler, an unknown element, any
  outside reference, CSS escapes or at-rules, or too many elements (counting `<use>` copies).
  The one exception to "refused" is a plain document type, which is cut out. resvg renders it.
  A drawing with letters outside Latin, Greek and Cyrillic goes to the SVG reader inside sharp
  instead, because resvg draws boxes or overlapping letters when scripts share a line. That reader
  only ever gets the text safeSvg accepted and wrote out again, never the user's own bytes.
- Not counted: what `pattern`, `mask`, `clipPath`, `marker` and `filter` expand to. Nested ones, or a heavy filter,
  run until the time or memory limit ends the job's own process, in either renderer. A job with an SVG has its own,
  shorter time: `convert.image.svgTimeoutMs`, set in `prepareJob`.
- An element with over 1,000 attributes is refused before the drawing is read; reading them is the slow part.
- Large pictures are unpacked through `/tmp`, which all jobs share. When it is full the job answers `BUSY`, not
  `SOURCE_CORRUPT`.
- A QR is verified by reading every module back from the produced picture. It is not an independent
  decoder (none is installed).
- Every output is reopened before `ok`. Animations survive only to gif and webp; an
  animated PNG is read as its first frame and says so.
- Limits come from `job.limits` and `imageEngineSettings` (`@claw/shared-convert`); both come with the job.

Test: `npx vitest run src/engines/image --maxWorkers=1`. HEIC and BMP decoding use image programs, so
check them in the `system` image (see the app's CLAUDE.md).
Real files through the real worker, opened again by other programs:
`node scripts/qa/file-studio/run-worker-cases.mjs images`.
