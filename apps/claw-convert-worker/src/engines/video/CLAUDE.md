# Video engine (file studio S18)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Short video only: change container (mp4, mov, mkv, webm; avi, mpg and ogv are read, never written), trim, split, join, slideshow from pictures,
compress (to a quality or a byte size), resize, crop, rotate, mute, speed, volume, GIF, stills, sound
extraction, subtitle extraction and soft-muxing an attached SRT/VTT.

- Length, size and height come from `job.limits`; everything else from `videoEngineSettings`
  (`@claw/shared-convert`), sent with the job.
  Over a limit is refused with the number. The height cap is the short side of the picture, so portrait
  720x1280 passes at 720.
- Every source's packets are listed first (`readPackets`): a file cut short is `SOURCE_CORRUPT`, a GIF is as
  long as the pictures and not the sound, and a still is the last picture that had started by then.
- What a player would show is what is delivered: wide pixels are squared, HDR (HLG, HDR10) is brought back to
  ordinary colours, a picture stored turned is turned for good where the container cannot say so (mkv, webm),
  and clear parts of a GIF become white with a `transparency` note.
- Streams are copied when the container takes them; otherwise H.264/AAC, or VP9/Opus for webm.
- Location and device metadata are removed unless the `metadata` op says keep.
- Every output is probed and fully decoded before success. A compressed file is never larger than asked;
  one already small enough is not re-encoded, and "smaller" with no number aims at 70% when quality alone fails.
- Subtitle files may be UTF-8, UTF-16 or an old code page. Lines after the end of the video are dropped. The track
  is copied from our own clean SRT or VTT: ffmpeg's rewriting loses words such as `<3`.
- **Limits are held on the real stream, not the header (security review 2026-12-22).** Every `-i` of every
  ffmpeg call gets `-max_pixels` (`maxPixels` plus 10%: decoders store whole blocks), so a stream that grows
  from 64x64 to 12000x12000 after the header was read is refused with `pixels` (`withPixelCap`,
  `video-refusal.utility.ts`; slideshow shares it). Stills, split parts and batch inputs keep a running total
  of files and bytes (`assertDeliverable`) and stop at the first one past `maxOutputFiles`/`maxOutputBytes`:
  the shared 512 MB `/tmp` must never hold what the end check would only refuse later. The number in that
  refusal is what existed when it stopped, not the full wanted count. A batch input that failed leaves no
  file behind (`removeStem`).
- **Only the decoders and containers of the supported inputs may run (security review 2026-12-22).** Every
  ffmpeg and ffprobe input of the video, slideshow and audio engines goes through `ffmpegInput` (or `inputArgs` for
  stills), which carries `-protocol_whitelist`, `-format_whitelist MEDIA_DEMUXERS` and
  `-codec_whitelist MEDIA_DECODERS` (in `core/constants/media.constants.ts`, `invariant(security)`). The list is by decoder name, not codec
  name (AV1 is `libdav1d`, MP3 is `mp3float`). A stream outside it, in the header or half way through, is refused as
  `UNSUPPORTED_SOURCE` `{ check: 'codec' }` (never `ENGINE_UNAVAILABLE`) only when no picture can be read. The tail kept
  out is named in the constant's comment (FFV1, HuffYUV, VC-1, WMV, TrueHD, DTS, WMA, Speex and others): add a name only
  with a real file that needs it, and run the video and audio worker cases. A new `-i` anywhere else must use `ffmpegInput`.
- **Old clips are read as sources only (AVI, MPG, OGV; 2026-12-23).** `FileFormat.AVI`, `MPG` (MPEG program stream,
  transport stream `.ts` and bare MPEG video, told apart by ffprobe's `format_name` containing `mpeg`) and `OGV` are
  in `VIDEO_INPUTS`, never in an output table. Demuxers `avi,mpeg,mpegts,mpegvideo`; decoders `mpeg1video` (VCD, .mpg),
  `theora` (.ogv), `msmpeg4v2,msmpeg4` (DivX 2 and 3 AVI), `mp2` (MP2 sound of .mpg, .ts, some AVI) and
  `aac_latm` (broadcast .ts). The AVI reader opens a GAB2 subtitle as a nested file with the same format allow-list,
  so a playlist, concat list or SDP inside one never opens (worker cases "an AVI whose subtitle stream is ...").
  A Theora file of a still picture stores only the frames that change, and ffmpeg pads its length by a third of a
  second (plain ffmpeg does the same). 3GP and 3G2 reach the engine as `mp4`. Raw HEVC (`video/hevc`) is not read: it has no timestamps or length.
- **A track that is not opened never stops a conversion.** ffprobe opens every stream's decoder and fails on the first
  one off the list, so when the probe says `UNSUPPORTED_SOURCE codec`, `readableCopy` (`core/media/readable-copy.utility.ts`)
  opens each track on its own (one frame, ffmpeg only fails for tracks it maps), copies the readable ones without
  decoding into `readable-<n>.mkv` (subtitles, data, metadata and chapters dropped), and the engine goes on with that file
  as `mkv`. `info.notes` carries `trackLeftOut` (a track was left out) or `soundUnreadable` (the only sound, the video is
  kept without it); the chat says them in 13 languages (`file-route-replies.constants.ts`). No readable picture:
  the original refusal stays. Not covered by a real file: an unlisted subtitle track (unit test only).
- Attacked and refused already: HLS, concat, SDP and DASH lists renamed to mp4/mkv/webm/mov/gif/srt/vtt
  (format and protocol allow-lists), crafted dimensions in the header, subtitle text reaching a filter
  string (cues are rewritten to our own SRT/VTT; `-->` and `--->` never stay in cue text).
- Not built: burned-in subtitles (no op says "burn"), watermark/logo, reverse, loop, cutting out a middle
  part, subtitle translation or speech to subtitles (both belong to services that run models).

Tests: `npx vitest run src/engines/video src/engines/slideshow --maxWorkers=1`. The unit tests fake the tools; check behaviour
against real ffmpeg after changing any argument list:
`node scripts/qa/file-studio/run-worker-cases.mjs video --image <worker image>` (from the repo root).
