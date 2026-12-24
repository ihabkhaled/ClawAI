# motion engine (drawn video)

A MotionSpec (JSON, input 0) plus its pictures, clips and sound (later inputs, found by `FileJobInput.name` = asset id) becomes
one MP4. The engine id is `motion` (heavy: its own one-at-a-time line, `convert.heavy.*` limits; see the worker's CLAUDE.md). The scene
drawers (`scenes/`) and the table of looks (`styles/`) feed this folder, which lays their layers on a frame and runs ffmpeg.
`supports()` takes the storyboard and the pictures, clips and sound beside it (the worker checks every input), output MP4 only.

1. Nothing of the spec reaches ffmpeg as text: only numbers, our own transition names (`MOVE_TRANSITIONS`) and worker-made paths.
2. One scene at a time: layers are drawn to PNG (sharp), piped to ffmpeg on stdin (never on disk), written as `scene-N.mp4`;
   the join step adds voice and music and re-encodes once. Chart and number scenes move for `maxAnimatedSeconds` only.
3. Every limit is a `convert.motion.*` value (`MotionSettingValues`); the render has one deadline, each program gets the time left.
4. Stop is the job's signal: `runTool` kills the process tree; between steps `withinDeadline` refuses.
5. A drawing with a script, a doctype or a link that is not `#id` or an embedded PNG/JPEG/WebP is refused (`UNSAFE_SVG`).
6. Every box is whole pixels with an **even** width and height (`checkedBox`): yuv420p halves odd sizes and ffmpeg then refuses to merge a picture
   with its corner mask. Found by the first real render.
7. Frames are drawn by sharp (librsvg) in the order background, pictures, layers, captions. Captions are sized by the **short side**.
   The caption's height is measured first (`captionReserve`) and handed to the drawer as `bottomReserve`, which shrinks the **safe area from the
   bottom**, so charts, pies and pictures never sit under the band (seen in the first 60 s render).
8. Measured in the production container limits (2 CPU, 2 GB, `/tmp` 512 MB): see `docs/04-backend/service-guide-convert-worker.md`.
