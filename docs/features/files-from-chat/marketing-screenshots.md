# Files in chat: marketing screenshots and video

The public page `/features/files-from-chat` shows two real captures of the product (`converted-files.webp`,
`scan-to-sheet.webp`, taken 2026-12-23 on the local file studio stack) and then the Files page and a chat
(`MarketingSceneId.FILES`, `CHAT_CONVERSATION`). The Drive capture and the demo video are still recorded gaps against
[rule 66](../../../rules/66-every-flagship-feature-ships-a-public-marketing-page.md), not a finished state. They must come
from a running stack that has the convert worker: a capture with stubbed answers would show a result the product did not
produce.

## To capture

English, light theme, conversation column at a 1280 px viewport, a test account, no wallet, sidebar, model price or real
person. Save lossy WebP to a new folder `files-from-chat` in `apps/claw-frontend/public/marketing/`.

| File                   | Request and attachment                           | Must show                                                   |
| ---------------------- | ------------------------------------------------ | ----------------------------------------------------------- |
| `converted-files.webp` | Two small PDFs, "merge both"                     | The short request and the finished file card with Download  |
| `scan-to-sheet.webp`   | A photo of an invented printed table, "to excel" | The XLSX card and the list of cells to check                |
| `send-to-drive.webp`   | "save it to my drive" after one of the above     | The card with the destination, before the button is pressed |

Captured (2026-12-23, second take): `converted-files.webp` (920 x 496) and `scan-to-sheet.webp` (920 x 494). Both are crops of the
conversation column inside its border, from a headless browser at 1280 px, English, light, signed in to a stack test account, on
a production build. The badge under each answer reads "File tools", not the stored `CLAW / file-turn` (first take, retired). The
merged file is called `merged.pdf` by the chat. The model replies are the stack's scripted model; the file turn, the convert
worker and the cards are the real product. The table photo is an invented "stock count" (a clean table, two numbers with their
strokes cut and a smudge); the reading names the cells it doubts in the reply text, here `D9` (a clean scan lists none, and a
blurry one is refused). The two PDFs are invented "Shelf A / Shelf B stock list" pages. Not captured: `send-to-drive.webp`.
Google Drive is not part of the local stack, and a Drive card would need a real or faked Drive; take it from a staging account
that has Drive connected.

Use invented data. For the video, record the first request from typing to download, cut the waiting time, no sound, with a
poster and a text summary, and list it in `marketing-videos.constants.ts`.

## Wiring a capture

1. Add a `MarketingSceneId` and its true size in `marketing-scenes.constants.ts`, and put it first in
   `FEATURE_CAPABILITY_SCENES[FeatureCapability.FILES_FROM_CHAT]`.
2. Add alt text and a caption in `marketing-scenes-content/<locale>.constants.ts` (13 locales).
3. Add the file and size to `FEATURE_SHOTS` in `marketing-scenes.test.ts`.

## What the page may claim

Only what the capability matrix (`packages/shared-types/src/file/matrix/`) and the setting defaults say;
`files-from-chat-feature-page.test.tsx` fails when they differ. Never claim Office to PDF with the same layout, never name a
platform to download from, and never state a plan's daily number (administrators change it).
