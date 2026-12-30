# Assemble engine (provider-tools part E5)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Joins generated clips, a voice-over and music into one MP4: one picture size and frame rate, short dips
between clips, music lowered under the voice, even loudness, captions burned from our own text.

- **Input**: exactly one JSON input is the `AssembleSpec` (`assembleSpecSchema`, `@claw/shared-convert`); every other
  input is an asset, matched to the spec's `assetId` by the input's `name` (a label, never a path). An asset nobody
  uses, a missing one or a repeated name is refused. Output is MP4 only.
- **Shape**: `height` is the short side (9:16 at 720 is 720x1280). A clip is cut to the shape (scale to cover, crop),
  never stretched and never barred. Clips never run past their file: a longer `seconds` is cut to what exists.
- **Limits**: counts, longest video, caption length and fade come from `assembleSettings` (`convert.assemble.*`);
  size, height, pixels, time and memory from `job.limits`. Everything that needs no encoding is checked first
  (`assemble-spec`, `assemble-sources`), so a bad request costs nothing. Each program gets only the time the job has left
  (`assemble-clock`).
- **The 512 MB `/tmp`** (REVIEW.md item 9): clips are encoded one at a time into small parts, and a clip's source file
  is deleted as soon as no later clip uses it; the parts are deleted once the final file is written. The total of the
  parts is held to `job.limits.maxInputBytes`. The final pass reads parts, voice and music and writes the one output.
- **Sound**: clip sound (only where `keepSound`), music (at `musicPercent`, looped) and voice; clip sound and music are
  lowered under the voice with `sidechaincompress` (`duckRatio`), then one `loudnorm` pass to `loudnessTargetLufs`. A voice
  longer than the picture is refused, never cut. Silence stays silence (no loudness pass).
- **Captions**: text goes only into the last field of an ASS `Dialogue` line after `captionText` (no `{ } \`, no control
  or direction characters, no emoji). The script of each caption (Latin, Arabic, Hebrew, Devanagari, Thai, kana, hangul,
  Han) picks its Noto font, direction and line length; libass runs with `shaping=complex`; lines are wrapped here. The
  file is written beside the job and ffmpeg runs in that directory, so no path is ever put in a filter.
- Not built: crossfades (a dip to black is used), animated captions, loudness in two passes, any clip kind but video.

Tests: `npx vitest run src/engines/assemble --maxWorkers=1`. They fake nothing about ffmpeg and never start it; the
filter graphs are checked for balance only. Check the real arguments with made-up clips in the worker image
(`node scripts/qa/file-studio/run-worker-cases.mjs`), including Arabic and Chinese captions, a silent clip, mixed frame rates
and sizes, Stop, and peak memory under the production limits.
