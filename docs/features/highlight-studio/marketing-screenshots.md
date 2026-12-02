# Highlight Studio: retaking the marketing screenshots and the demo video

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
limit (the whole "Your Highlight limits" block under the link field and on `/highlights`: "N of N Highlight jobs used this
month", "Longest video", "Up to N clips per job", "Up to N jobs a day", and its "Compare plans" table; "From 1 to N"), a model name ("Judged by"),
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

## The demo video

`public/marketing/videos/highlight-studio-demo.mp4` and its `-poster.jpg`, registered as `highlight-studio-demo` in
`constants/marketing-videos.constants.ts` (placement `HIGHLIGHT_STUDIO`, own `uploadDate`). The player is the shared
`MarketingVideo`: lazy poster, no video bytes before the click. It has no sound, so it has no caption track; its text
equivalent is the video's description (`marketing.videos.local.highlights.description`, 13 locales) and the five
steps on the page. A test fails when the mp4 is 4 MB or more or the poster 150 KB or more.

Recorded 2026-12-01, English, dark theme, 1280x720, 62 s, about 2.5 MB, H.264 with no audio track, local stack: one
real job (nothing stubbed, 86 s of real processing), with the waiting time cut out between scenes. The finished
results were filmed a few minutes later from the same job, inside its 2-hour window. Footage: "NASA ScienceCasts:
Observing Lightning from the International Space Station" (NASA Science, `youtube.com/watch?v=KRTJyDkb0EU`, YouTube
licence field "Creative Commons Attribution license (reuse allowed)"). Some frames credit ESA and a photographer. The
description in every locale names the title, the channel, the link and CC BY, says that the clip thumbnails are
blurred so that no person or logo from the footage shows, and that NASA does not endorse ClawAI.

How to retake:

1. Switch the Highlight policy on locally (`featureEnabled`), and switch it back afterwards.
2. Create a throwaway account, set its own password through `PATCH /users/me/password`, and leave it on **Free**:
   ClawAI pays a Free video, so the price step says "ClawAI covers it" and no money figure reaches a frame.
3. Sign in in a context that is **not** recorded, then record a second context with that storage state
   (`recordVideo`, headless only). Hide the app shell (sidebar, header with the account name, version badge), the
   trial banner, development overlays and the plan-limit lines (under the link field and the two hints under the clip
   count and length; the model step's "Pick 3 AI models." stays, the page itself says Free picks 3). Add a pointer
   dot: a headless recording has no cursor.
   **Blur every clip thumbnail whole, with a style rule in place before the first paint** (`filter: blur(9px)` on the
   card's `img`). The footage shows people, photographer credits and NASA's insignia, and rule 66 allows no real
   person. Never play a clip on camera.
4. Note the start and end of each scene while recording. The video starts at the first paint, not at page creation,
   so show a one-colour full-screen frame before the first scene and after the last, find both in the video and
   shift the scene times by that offset (the two offsets must agree). Cut and join the ranges with `ffmpeg` in a
   throwaway container (`-an -c:v libx264 -crf 28 -pix_fmt yuv420p -movflags +faststart`). The repo's live-service image has
   `ffmpeg`.
5. Before it ships, sample the result at 2 frames a second or more and look at every frame and the poster: no person,
   no person's name (read every title, description, tag and research line the models wrote: if one names a person,
   blur that text box and record the job again or the results scenes), no account name or email, no money figure, no
   NASA insignia, no other person's upload. Update the duration in the registry and the description when
   the scenes change. Cached files are immutable (`next.config.mjs`): a replaced video needs a **new file name**
   once it has been deployed.
6. Delete the job and the account.

The model list in the video shows model names. That is the one place the page shows them (the owner asked for the
model step); the page's own text still names none.

## The numbers on the page are live, so there is nothing to retake for them

The per-plan section of `/features/highlight-studio` (jobs a month and a day, longest video, clips per job, output
quality) is drawn from `GET /api/v1/highlights/plans` on the server and shows no picture. Its figures follow the admin
policy within a minute (ADR-256); when the route is unreachable or answers 503 the section is simply absent. The page's
copy writes no such number (a test fails on one), so a policy change never makes this page, its screenshots or its
video wrong. To check it: open `/en/features/highlight-studio` and `/ar/features/highlight-studio` and read the cards
against the admin policy editor (`/admin/highlights`, plans).
