---
name: add-a-motion-scene-or-style
summary: Add a scene kind, a movement or a style to the drawn (motion) video - the checked form, the drawing code in convert-worker, right-to-left and CJK tests, the model's instructions, docs.
task_keywords:
  [
    motion video,
    storyboard,
    MotionSpec,
    scene kind,
    video style,
    drawn video,
    generate_video,
    assemble,
  ]
applies_to:
  [shared-convert, claw-convert-worker, claw-file-service, claw-image-service, claw-chat-service]
required_rules:
  [
    78-a-generated-video-is-a-checked-storyboard,
    73-every-byte-a-user-hands-us-is-scanned-before-use,
    76-business-and-operational-numbers-are-registry-settings,
  ]
required_docs:
  [docs/13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md]
validation_lane: git commit + git push - the hooks gate the change (rules/23 gate matrix)
---

# Skill: Add a motion scene or style

The base is built and rendered for real in the worker image (the `motion` engine, six styles, 13 scene kinds, and the `assemble` engine that joins clips). A
drawn video is a checked form that our code draws; the paths below exist. The sizes, times and memory a render takes are in
[the worker guide](../docs/04-backend/service-guide-convert-worker.md#the-two-heavy-engines).

Read [ADR-329](../docs/13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md) and
[rule 78](../rules/78-a-generated-video-is-a-checked-storyboard.md) first. A drawn video is a checked form that our code draws.
A model never writes code, a path, a link or ffmpeg text.

## When to use

- A new scene kind (beyond title, text, picture, picture-text, list, quote, chart, number, steps, compare, logo, clip, end).
- A new movement (beyond none, fade, slide, zoom, wipe) or a new style (beyond clean, bold, night, paper, neon, story).

## When NOT to use

- A new filmed vendor or model: [`add-a-media-generation-provider.md`](add-a-media-generation-provider.md).
- A new size, length or count limit: a registry setting (rule 76), not a new kind.

## Steps, in order

1. **The form first.** In `packages/shared-convert/src/motion/` add the id to the enum (`motion.enums.ts`) **and to the one list** in
   `motion.constants.ts` (`MOTION_STYLE_IDS`, `MOTION_SCENE_KINDS`, `MOTION_SHAPES`, `MOTION_MOVES`, `MOTION_HEIGHTS`,
   `MOTION_FPS`), then the field in `motionSpecSchema`, with a fixed list or a hard length limit. The clip-joining engine reads the same lists
   (`ASSEMBLE_*`). No free-text field where a list will do. Keep `version` 1 unless an old stored storyboard stops validating.
   `apps/claw-convert-worker/src/engines/motion/__tests__/shared-lists.spec.ts` fails when a table in the worker has another set.
2. **The drawing.** In `apps/claw-convert-worker/src/engines/motion/` draw the layer once as a picture (`scenes/`: SVG layers drawn by sharp
   and librsvg, whose `text-anchor` is logical, so a right-to-left line flips it), then move it with a filter built from checked numbers.
   A style is one data row in `styles/styles.constants.ts` (colours, weights, capitals, captions, motion); the drawer only adds its decoration and
   card radius (`scenes/scene-styles.constants.ts`). A new scene kind is a drawer plus one line in `KIND_DRAWERS`. Text reaches ffmpeg
   only through a file. Never write frames to disk (`/tmp` is 512 MB inside the 2 GB); never open a link or a font from the internet.
3. **Right-to-left and CJK.** Add a spec per script that must work (Arabic, Hebrew, Chinese, Japanese, Korean) and check the shaped
   result. Fonts are the worker's own; a missing glyph is a failing test.
4. **Limits.** A count or length the new thing needs is a `convert.motion.*` registry setting (`packages/shared-convert/src/settings/motion.settings.ts`)
   with a seeded default and bounds, never a constant; its title and description go in 13 languages in
   `apps/claw-frontend/src/lib/i18n/locales/registry-setting-text/convert-compose.ts` (the guard test fails without them).
5. **The model's instructions.** Add the new id and one short example to the storyboard writer's instructions in chat-service, and the
   repair step's list. The list the model sees is the list the schema accepts. `apps/claw-chat-service/src/modules/video-director/__tests__/director-motion.spec.ts` checks it for styles, moves, shapes, heights and frame rates (every listed value must pass `motionSpecSchema`), and that picture kinds are offered only when a picture was given; it does **not** compare the scene kinds, so check those by hand until a test exists.
6. **Tests.** A schema spec (accepts the good one, rejects a hostile one: huge text, unknown id, path-like value), a draw spec
   per scene or style, and a bounded-memory render check. Hostile text must come out as drawn letters, never as a command.
7. **Measure and look.** Build the worker image and run `apps/claw-convert-worker/scripts/render-samples.mjs` in a container with the production
   limits (2 CPU, 2 GB, `/tmp` 512 MB; the header of the script has the command): it renders English and Arabic 9:16, a 60 s 16:9, a join of clips,
   all six styles, the short-line check and Stop, and writes contact sheets. Report time and peak memory (over 1.5 GB stops the slice) and **read the
   sheets yourself**: cut text, reversed Arabic, missing glyphs, empty picture slots and jumps are the usual faults.
8. **Docs, same change** (rule 63): the convert-worker `CLAUDE.md`, `docs/04-backend/service-guide-image.md`, the public feature page
   if a claim changes (rule 66), and the 13 locales for any label (rule 20).

## Failure modes

- A model invents a scene id: the schema rejects it, the repair step runs once, then a fixed sentence reaches the user.
- Text overflows a scene: the limit is in the form, not in the drawing.
- Right-to-left text comes out reversed or unjoined: shape it before drawing; do not flip the picture.
- Worker out of memory: a layer was kept for every frame; draw once and reuse.

## Add an illustration

1. Add the name to `ArtName` (`apps/claw-convert-worker/src/engines/motion/scenes/scene.enums.ts`); a more particular name goes earlier.
2. Draw it in `art-drawings.constants.ts` (400 by 400, our own vectors only; scrolling strips repeat every `amount` units) and add its words
   in all 13 languages to `art-keywords.constants.ts`.
3. A subject with no drawing needs nothing: the director names one emoji per scene (`icon`). Add a drawing only for a richer, moving one
   chosen from words.
4. Run `art.spec.ts`, then render and **look** at it (rule 65); measure a 60 s render, each moving piece is one more ffmpeg input.
