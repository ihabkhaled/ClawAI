# Niche formats (S20)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

`buildNicheFile()` makes one file from one source; `runNicheBuild()` runs it in a worker thread for a `NICHE` job: ICS, VCF, SRT, VTT, IPYNB, TEX, EPUB, STL, ODT and
RTF out; SRT and VTT to each other or TXT; DOCX, ODT, RTF and EPUB to TXT. No network, no shell, no code execution.

- A model returns a small JSON spec (`schemas/`); our code writes the file syntax. The job input for that is JSON.
- Calendar, contacts, subtitles, notebook, EPUB, ODT, RTF and STL are re-read or structurally checked before `ok`; TeX and
  TXT output are not. A failure is an error code plus `errorParams.reason`.
- Every spec object is strict: an unknown field is refused, never dropped. Calendar series take `count` or `until`,
  and an event takes one `reminderMinutes`.
- Text is read once and in linear time (nested Word paragraphs, text boxes, ODT bodies); nothing the user wrote is
  dropped: only real subtitle tags are stripped, `\ucN` is honoured, table cells become tabs and rows lines.
- A timed calendar event without a time zone is refused (ask). Phone numbers are never rewritten beyond digit script.
- ODT and RTF lay Markdown out (`text-document.utility.ts`): headings, lists, tables, links, marks. Right-to-left
  blocks are aligned `right` in ODT (LibreOffice takes `start` for left) and carry their marks after both `\ltrch` and
  `\rtlch` in RTF, or Arabic loses bold and size. TeX picks fonts by script and needs XeLaTeX for right-to-left text.
- TeX equations pass an allow-list of commands. STL is boxes (add or cut), cylinders and tubes only.
- Limits and switches: `settings/niche-formats.settings.ts`. Texts: claw-frontend `locales/file-studio/`.
- Not reachable through a job: subtitle time shift, translation, cues from transcript segments
  (`shiftCues`, `withTranslatedTexts`, `cuesFromSegments` are exported for the host).
- It reads uploaded bytes (subtitles, documents): the host must scan them first (rules/73).
- Never spread a list the user sizes into a call (`Math.min(...headings)`, `push(...many)`): 200,000 headings overflowed
  the stack and the job failed as `CONVERSION_FAILED` instead of `LIMIT_EXCEEDED`. Loop.
- `__tests__/niche-attacks.spec.ts` holds the review's attacks (2026-12-22): forged lines in ICS, VCF, SRT and VTT
  fields, TeX commands in text and equations, scripts, bad links and pictures in a book. All of them were already safe
  except the heading count above; keep them when a builder changes.
- A calendar's time zone block is worked out for the years 1970 to 2100 only (`ZONE_FIRST_YEAR`, `ZONE_LAST_YEAR`): an
  event of the year 0001 and one of 9999 made it walk every day between, 23 s for one zone, 40 s of a 30 s worker for two.
- Real files, opened by other programs: `node scripts/qa/file-studio/niche/run.mjs [--only <text>] [--out <dir>]`.
