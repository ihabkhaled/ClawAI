# Data engine (slice S14)

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Converts and edits data files and spreadsheets in code; a model only supplies the validated `FileOp`
list and never sees or retypes a row.

- In: csv, tsv, txt (delimited), json/ndjson, yaml, xml, toml, xlsx, ods, parquet.
- Out: csv, tsv, json, yaml, xml, toml, sql (PostgreSQL/SQLite style), xlsx, ods, parquet.
- Ops: filter, sort, dedupe, columns, sheets, merge, split (by N rows, by column, per sheet).
- First row is the header. CSV/XML text becomes numbers, booleans or (XLSX, ODS) ISO dates only when the
  whole column converts back to the same text. A column of prices (`5.00`, `19.99`) becomes numbers that
  keep showing their decimals; `1.1` beside `1.10` is a version and stays text. Numbers too big for
  JavaScript keep their digits (`RawNumber`).
- Dates are written without a time zone: `2024-01-05`, `2024-01-05T14:30:00`, `09:15:00`.
- An object moves keys such as `2023` to the front, so table writers never go through one and readers
  carry a `keyOrder`.
- Text that is not UTF-8 or UTF-16: `utilities/encoding.utility.ts` picks the reading with the fewest
  impossible words. The detector alone is wrong on short tables.
- The CSV delimiter is worked out from the first 20 records, or named by an Excel `sep=;` line; our own
  CSV is reopened with its comma. Strict rules first, then a space before a quote, then `27" wide`.
- Filters and sorts read written amounts (`$5,000`, `1.200,50 €`, `(300)`, Arabic digits); the column
  decides the decimal mark, and `1,200` alone is 1200. A cell with digits that cannot be read
  (`5 kg`, `1.2k`) refuses a number comparison instead of dropping the row.
- They also read written dates (`date.utility.ts`): the column decides day or month first, else day first.
- A merge matches headers without their case and outer spaces.
- ODS is read as a stream of tags (`xml-tokens.utility.ts`): a tree of a full sheet does not fit in 1 GB.
- Blank sheets are skipped, but count when a sheet is chosen by its place.
- Padded size (widest row times rows) is checked before any padding.
- Refused: DTD/entities, custom YAML tags, alias bombs, macro or linked workbooks, encrypted
  files, binary read as text, formulas saved without a result (`formula_values`: blanking them would
  lose data), LZ4 Parquet (`parquet_codec`), anything over a limit (with the number).
- **Small file, huge result (security review 2026-12-22).** Text is counted as it is read, not once per cell:
  `assertTables` and `toTree` count cell text against `maxInflatedBytes` (a megabyte cell repeated in a
  repeated row), `listInside` checks columns and cells before repeating the fields around a list, and
  `assertNamesFit` adds up column names times rows before a writer that repeats them (JSON, YAML, TOML,
  XML, SQL). A YAML file counts alias text over all its documents.
- **A far-away cell is found by what the part holds, not by its name** (`xlsx.reader.ts` `isSheet`): rows and
  cells are read in any spelling (lower case, character references, longer numbers, no reference at all, a
  row alone) before the library builds its dense grid.
- **No pattern repeats over the characters of a tag.** A tag is walked by `tagEnd` (`xml-tag.utility.ts`, one
  pass, quotes respected) because a pattern repeat over millions of attributes overflows the stack and the
  workbook library takes the square of a tag's attributes (9 s for 12 MB). A tag over `XML_MAX_TAG_CHARS` (2 MiB)
  and more than `XML_MAX_NAMESPACES` (200) names in force are `SOURCE_CORRUPT` `workbook`, for XLSX parts
  (every part, whatever its name) and for the ODS tokenizer. The sheet patterns in `xlsx.reader.ts` (`SHEET_DATA`,
  `FORMULA_CELL` and the others) are linear: `data-attacks.spec.ts` times them on millions of hostile characters.
- Attacked and refused or harmless already: billion laughs, deep JSON/YAML/TOML/XML, `__proto__` and
  `constructor` as keys or column names, a DOCTYPE in UTF-16, long comments and CDATA, CSV quote storms.
  CSV, TSV, SQL and sheet outputs go through `csvSafeCell`/quoting (a leading `=`, `+`, `-`, `@` is neutralised).
- Every output is reopened and its counts compared before it is reported.
- Limits and switches: `dataEngineSettings` (`@claw/shared-convert`), sent with the job. Refusal texts: `data-translations.ts`.
