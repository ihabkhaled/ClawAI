# Highlight Studio: retaking the marketing screenshots

The public page `/features/highlight-studio` shows five real captures from `apps/claw-frontend/public/marketing/highlight-studio/`.
Sizes live in `apps/claw-frontend/src/constants/highlight-studio-marketing.constants.ts`; a page test fails when a file
is missing or is 100 KB or more. Current captures: 2026-11-30, English, local stack.

| File                  | Screen                                  | Theme | Source capture, crop (left, top, width, height) |
| --------------------- | --------------------------------------- | ----- | ----------------------------------------------- |
| `finished-clips.webp` | `/highlights/<job>`, the clip grid      | dark  | 1440x900 viewport: 296, 66, 1104, 810           |
| `paste-link.webp`     | `/highlights/new`, step 1               | light | 1280x800 viewport: 288, 270, 960, 276           |
| `choose-moments.webp` | `/highlights/new`, step 3, categories   | light | 1280x800 viewport: 288, 342, 960, 458           |
| `job-progress.webp`   | `/highlights/<job>`, the finished steps | dark  | 1440x900 viewport: 288, 140, 840, 404           |
| `clip-card.webp`      | one clip card (element screenshot)      | dark  | 352 wide: 0, 0, 352, 734                        |

Step 2 (the model picker) has no picture on purpose: the list names models.

## What a capture must not show

A user name or avatar, the sidebar version badge, the development-server badge, a trial banner, a money figure, a plan
limit ("Videos up to N minutes on your plan", "N of N monthly jobs used", "From 1 to N"), a model name ("Judged by"),
or any private link. Crop to the product area.

## Footage

Use footage that may be shown publicly. The current captures use a NASA ScienceCast (US government work); the page
credits "NASA Science" and says NASA does not endorse ClawAI. NASA's insignia must not appear. Change the credit line
(`screenshotNote`, 13 locales) with the footage.

## How to retake

1. Local stack, `https://claw.local`, headless Playwright only. A real job needs the Highlight policy switched on
   locally and costs real model money; restore the policy and delete the job afterwards.
2. Take PNGs, then crop and convert with `sharp` (`.extract(region).webp({ quality: 82 })`).
3. Update width and height in the constants, run the highlight marketing tests, and look at the page at 390 and
   1440 px in `en` and `ar`.

## Not done

No demo video exists. When one is recorded, add it with a poster, click-to-play, a transcript or captions and
`VideoObject` data through `marketing-videos.constants.ts` (skill `ship-a-feature-marketing-page`, step 10).
