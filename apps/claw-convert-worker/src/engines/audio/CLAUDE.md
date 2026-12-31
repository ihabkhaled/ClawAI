# Audio engine (S17)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Short audio with ffmpeg, and subtitle files from timed text.

- **Does:** convert to mp3, wav, m4a, ogg (vorbis), opus, flac; take the audio out of mp4, mov, webm,
  mkv; `trim`, `merge`, `volume`, `speed`, `compress` (quality or target bytes), `metadata`. Timed
  transcript (`[mm:ss]` lines or segment JSON), SRT or VTT in, SRT, VTT or TXT out, words copied.
- **Does not:** transcribe or speak (no network here), split, fade, reverse, mono on request.
- **Order of ops:** join, trim (positions in the joined audio), speed, volume (boosts are limited).
- **Limits:** duration (300 s of source, all joined inputs together; a slow `speed` may make the
  output longer) and bytes (15 MB, all inputs) come with the job. `convertAudioSettings` (`@claw/shared-convert`) adds
  switches and numbers; their values come with the job and the engine applies them (`audioRefusal`).
- **Cut-off sources** are refused (`SOURCE_CORRUPT`): decoded far below the stated length, or MP4 and
  Matroska packets that end early, or a WAV header that promises more bytes. A cut OGG, or an MP3 or
  FLAC that states no length, cannot be told. A scratch is fine; half a second gone is not.
- **Honesty:** length is measured by decoding, never read from the header. Each output is reopened
  (codec, container, length, size). A size to reach is tried at
  lower bitrates down to `minBitrateKbps`; `TARGET_SIZE_UNREACHABLE` then names the smallest size made.
  Untimed text is `NO_SUBTITLE_TRACK`. Tags and cover art are dropped unless asked to keep tags.
- **Only the decoders and containers of the supported inputs may run (security review 2026-12-22).** Every
  ffmpeg and ffprobe input of the audio engine (and the video engine, which shares it) goes through `ffmpegInput` (or `inputArgs` for
  stills), which carries `-protocol_whitelist`, `-format_whitelist MEDIA_DEMUXERS` and
  `-codec_whitelist MEDIA_DECODERS` (in `core/constants/media.constants.ts`, `invariant(security)`). The list is by decoder name, not codec
  name (AV1 is `libdav1d`, MP3 is `mp3float`). A stream outside it, in the header or half way through, is refused as
  `UNSUPPORTED_SOURCE` `{ check: 'codec' }` (never `ENGINE_UNAVAILABLE`) only when no sound can be read. The tail kept
  out is named in the constant's comment (TrueHD, DTS, WMA, Speex and others): add a name only with a real file that needs
  it, and run the video and audio worker cases. A new `-i` anywhere else must use `ffmpegInput`.
- **A sound track that is not opened never stops a conversion (2026-12-23).** When the probe says `UNSUPPORTED_SOURCE codec`,
  `readableCopy(..., 'audio')` copies only the readable sound tracks into `readable-<n>.mkv` and the job goes on with it;
  `info.notes` carries `trackLeftOut`. A file whose sound is all unreadable keeps the refusal. Sources also taken:
  raw AAC (`FileFormat.AAC`, source only) and the sound of AVI, MPG (incl. transport streams) and OGV (see the video guide).
- **Tests:** `npx vitest run src/engines/audio --maxWorkers=1` (ffmpeg is faked). Real programs:
  bundle the engine and run it in the `system` image, see the app's `CLAUDE.md`.
