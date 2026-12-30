# Slideshow engine

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Pictures (PNG, JPG, WEBP, TIFF) plus at most one sound file into one short MP4, MOV, MKV or WEBM.

- **Registration:** `createVideoWithSlideshowEngine(video, slideshow)` (`index.ts`) wraps the video engine under
  the video engine id, so the video limits and the one-media-job queue apply.
- **Length:** with sound, the sound's length (at least `minSecondsPerImage` per picture, silence
  after a short sound). Without, `secondsPerImage` each. `trim.endSec` sets the length (or the part
  of the sound used, with `startSec`). Over a limit is refused with the number, never cut.
- **Damaged sound:** a sound file cut short is refused (`SOURCE_CORRUPT`), never padded with silence. An MP3 states no
  reliable length, so it is used as long as it really is.
- **Pictures:** first bytes checked, pixels checked from the header, turned upright, flattened on
  black, fitted (never stretched unless asked) to one canvas; metadata is never copied. The first
  picture decides the shape unless a resize names one.
- **Verification:** the video engine's reopen, length and full-decode check, plus a sound track when
  one was given.
- **Ops:** `merge` (order), `trim`, `resize`, `metadata`. Anything else is refused.
- **Not handled:** HEIC, BMP and GIF pictures, transitions, captions.
