# compare engine

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Compares two files and writes a difference report. No model, no network.

- **Order:** the first input is the old side, the second the new one. Op: `COMPARE`.
- **Inputs:** text (txt, md, html source, tex, ipynb, ics, vcf, sql, srt, vtt), documents (pdf text layer,
  docx, odt, odp, pptx body text), data (csv, tsv, json, yaml, xml, toml, xlsx, ods, parquet, read with the
  data engine's readers and limits). Not: doc, xls, ppt, rtf, epub, images, media, archives.
- **Report:** txt, md, html, docx, csv, xlsx, json. No PDF output.
- **How:** two tables are matched by column name and by a key column when one exists (else by row order);
  a CSV column beside a typed one of a sheet by value (`5.00` is 5, `TRUE` is true); two trees by path (XML reads `1` and `"1"` alike); everything else line by line.
- **One long name is not repeated into a gigabyte (security review 2026-12-22).** A key, column or path is
  written into every difference, so the text of all differences is added up (`rowWriter`, `textChars` in
  `write-report.utility.ts`) against `maxOutputBytes` before anything is rendered, and refused as `outputBytes`.
  Reports are escaped for their format (HTML with a CSP, Markdown, `csvSafeCell` for CSV, text-typed XLSX cells).
  xmldom 0.9 reads a tag of 160,000 attributes in about 0.2 s (linear, measured 2026-12-25), so the document readers need no tag limit here.
- **Honesty:** what was not compared is written in the report (formatting, formulas, whitespace, order).
  A file with no text is refused. Over a `convert.compare.*` limit it refuses with the number.
- **Language:** `job.locale` when the caller sends it, else English (`compare-translations.ts`).
