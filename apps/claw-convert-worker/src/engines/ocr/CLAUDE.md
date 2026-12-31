# OCR engine (slice S25)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Scans and photos to text. Inputs: PDF, PNG, JPG, WEBP, GIF (one frame), TIFF (all pages), HEIC. Outputs: TXT,
MD, DOCX, searchable PDF, XLSX or CSV (a photographed table). Ops: `pages` (one PDF), `merge` (input order).

- **Language:** tesseract's script detection picks the data (Latin, Arabic and Persian, Chinese, Japanese,
  Cyrillic, Devanagari, Thai, Hebrew, Bengali, Korean). A weak reading tries the others, which replace the first
  only above `warnConfidence`. Other scripts (Greek, Tamil, Georgian ...) have no data in the image and are refused
  by name.
- **Too short to name the script:** a wrong script then scores up to 74, like a hard page in the right one. When a
  reading in another script beats the first and neither reaches `warnConfidence`, the job fails as `ocr_confidence`.
- **Neighbours:** tesseract writes Vietnamese with French letters at 92% and Urdu with Arabic ones at 87%, so a page
  that looks like one is read again with its own data (`NEIGHBOUR_LANGUAGES`). Urdu in the flowing Nastaliq hand is
  read badly either way and is refused by name; printed Naskh Urdu works. Indonesian needs no data of its own.
- **Confidence:** in the file name (`ocr-93pct.docx`), in `result.info.ocr` (`FileOcrReport`), as a `quality` loss note
  below `warnConfidence`, and for XLSX on a second sheet (`OCR`) listing doubtful cells by name (`C2`, `2!C2`). Below `minConfidence`, or with
  no text, no file is delivered.
- **Pictures** are opened only when their first bytes are a picture's: sharp also reads SVG, whatever the file is
  called, and an unchecked drawing must never reach that reader.
- **PDF:** pages without a picture use their own text layer. Locked, copy-protected and already searchable
  files are refused. A searchable PDF is rebuilt from page pictures (links, forms and metadata are not kept).
- **Tables:** the photo is made ready first (`ocr-table-image`, `ocr-light`): level again up to 10 degrees, even light, a
  dark desk and dark mode removed, light words on dark rows turned dark, ruling lines whitened. The grid is rebuilt
  from word boxes. An Arabic table is read again with Arabic data alone, which reads digits better than the mixed set.
  Merged cells and borderless tables with tight columns can come out wrong.
- **Numbers in a sheet:** decided per column with the data engine's rules (`1.200,50`, `1,200.00`, Arabic digits). Codes with
  leading zeros and more than 15 digits stay text.
- **Arabic and Persian digits** are read by our own digit reader, never by tesseract, which takes one for another with
  full confidence and often misses them. `ocr-ink` cuts the picture into lines, `ocr-digit-net` reads each with two small
  networks (`ocr-digit-weights`), `ocr-arabic-digits` decides what the marks mean. In a table the numbers are then painted
  over and tesseract reads only the words; in running text (`ocr-text-numbers`) each number is read twice and corrected,
  except in a searchable PDF, whose text layer is tesseract's own.
- **A number is doubtful, never silently picked,** when the two networks do not agree, when one is less sure than
  `numberConfidence`, when it is not clear whether `٬` is thousands or a decimal, or when only tesseract could read it.
  `FileOcrReport.numbersToCheck` counts them and names the first ones; the chat reply and the file card say it.
- **Doubt rules on top of that** (each one has a test): one mark with exactly three digits after it (`٣٬٩٢٢` or `٣٫٩٢٢`) is
  always doubtful, because the two marks look alike in many fonts and the values differ by a thousand; two or more
  Arabic-digit words in one cell mean one number came out in pieces; `numbersToCheck.places` names the first
  `MAX_PLACES` (40) and the reply says "…" for the rest.
- **Licence of the weights:** `ocr-digit-weights.constants.ts` (about 210 KB in the image, two networks of about 70,000
  weights) is our own work: trained from scratch on pictures of random numbers drawn in 29 font families of the `ofl/`
  folder of github.com/google/fonts (SIL Open Font Licence 1.1: Noto Naskh, Noto Sans and Noto Kufi Arabic, IBM Plex Sans
  Arabic, Cairo, Tajawal, Vazirmatn, Lateef, Mirza and others). No font file and no third-party model is in the repository
  or the image. Amiri, Scheherazade, Thabit, KacstOne, DejaVu, Nazli and the Microsoft fonts were only used to test, never
  to teach, and none is shipped. Tesseract data is unchanged (Debian `tesseract-ocr-*`, Apache-2.0).
- **Measured (2026-12-22, 7,696 made-up number cells, 13 fonts, the `digits` benchmark, old engine against this one):**
  right 9.9% against 66.9%; wrong and named 1,311 against 1,258; wrong and NOT named 895 (11.6%) against 73 (0.95%);
  nothing read 4,725 against 1,220. In the 11 fonts the reader never saw while learning (Noto Naskh and Noto Sans were
  in the teaching, so they flatter it): right 10.3% against 64.6%, wrong and not named 751 (11.5%) against 70 (1.07%).
  Of the 73, 21 are the Thabit font, 37 are searchable-PDF text layers (tesseract's own; a number cut short cannot be told
  from the text) and 21 are text outputs. 23% of the cells are right but still named: the price of the rule that nothing
  sure is silent. Digits of 18 px height are mostly not read (743 of 832 cells empty: the number is missing, not
  invented). Worker peak 908 MiB of 2 GiB, about 18 ms per line per network, 12 minutes for the whole benchmark.
- **Teaching the reader again:** `scripts/qa/file-studio/ocr-digits`: `training-lines.mjs` draws random tables in open fonts
  and cuts them with this engine's own code, `train.py` teaches and writes the weights file. Any change to `prepareTable`,
  `ocr-ink` or `LINE` changes what the reader sees: run the benchmark, and teach again when it got worse. Fonts to test
  with (all but Noto Naskh and Noto Sans in the benchmark) never go into the teaching.
- **Benchmark:** build `ocr-digits/Dockerfile` on the worker image, then `node scripts/qa/file-studio/run-worker-cases.mjs
digits --image <image> --out <dir>`. The number that matters is WRONG, NOT LISTED.
- **Settings:** `ocrSettings` and `ocrLanguageSettings` (`@claw/shared-convert`); `createOcrEngine(values)` gets the
  job's own.
- **Real-binary check:** bundle `createOcrEngine` with rolldown (keep `sharp` external, install its Linux build
  into the bundle folder) and run it in a `--network none` container of the `system` stage.
