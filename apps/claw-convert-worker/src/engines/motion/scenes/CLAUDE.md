# Motion scene pictures

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../../rules/65-akinator-runs-on-every-change.md)).**

`drawScene(scene, context)` draws one MotionSpec scene: an opaque background layer, picture slots and
transparent full-frame SVG layers (one per movable part: heading, each list row, each bar). Pure, no disk, no network.

- **Text**: cleaned (no controls, no bidi overrides, 2000 letters), wrapped with `Intl.Segmenter` (Chinese, Japanese, Thai
  dictionary words, closing marks never start a line, long words cut between letters, marks stay with their letter),
  shrunk to fit, then cut with an ellipsis. Widths are estimated, never measured: the estimate is a little wide on purpose.
- **Direction**: the first strong letter of the scene decides. The frames are drawn by librsvg through sharp, where `text-anchor` is
  logical: on a right-to-left line `start` is the right edge, so `textElements` flips the anchor for such a line (a real Arabic
  render in the worker image showed lists and headings cut off at the right edge before this).
- **Fonts**: the script's own Noto font first, then the style's Latin font; CJK variant by language (JP, KR, SC, TC).
- **`shapedText`**: true when a line mixes scripts. The motion engine draws every layer with sharp's SVG reader (as `engines/image/svg-render.utility.ts`
  does), which shapes Arabic, Hebrew, Indic and Thai per run, so the flag is informative only.
- **Pictures** are named by `PictureSlot` (asset id, box, fit); the SVG never references a file.
- **Styles**: colours, weights, serif and capitals come from the one table of looks (`../styles`, contrast-checked); `scene-styles.constants.ts` only
  adds the decoration and card radius. Capitals (`bold`, `neon`) are applied to the heading with `toLocaleUpperCase`; scripts without case do not change.
  The six looks were seen on real Noto fonts (contact sheets in the sample run).
- **Lists**: kinds, styles and shapes come from `@claw/shared-convert` (`MOTION_*`); `__tests__/shared-lists.spec.ts` in the engine folder compares them.
- **Compare** items: split in half; the first of each half is the column title.
- Add a scene kind: a drawer in a `draw-*.scenes.ts`, then a line in `KIND_DRAWERS` (`draw-scene.ts`) and `SCENE_KINDS`.
- **Words first**: the illustration is dropped when the text would be cut, shrunk past its floor or set under `ART_MIN_TEXT_UNITS`.
- **Sensitive words** (`art-sensitive.constants.ts`, 13 languages): no illustration. Add to it whenever in doubt.
- **The picture of a scene** (`art-plan.utility.ts`, `picturesOf`): the scene's `icon` (one emoji, set by the engine with the colour
  font, `ArtPart.glyph`), else the strongest drawing its own words name, else the video's subject. One picture never stands for two
  headings; a scene that would repeat one shows words alone. No special cases per subject.
- **Illustrations**: add a name to `ArtName`, its drawing to `art-drawings.constants.ts` (400 by 400) and its words to
  `art-keywords.constants.ts` (all 13 languages; narrow words, a wrong picture is worse than none). Look at every card before shipping (`__tests__/art.spec.ts` checks form only).
