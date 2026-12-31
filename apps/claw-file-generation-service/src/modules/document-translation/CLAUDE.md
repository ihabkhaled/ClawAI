# Document translation

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

`new DocumentTranslator(modelPort, createQuotaTokenMeter()).translate(request)` translates a whole DOCX, XLSX, PPTX,
SRT, VTT, TXT or MD file and returns the same format. `FileRenderManager` calls it for a
`TRANSLATION` job; the model is chat-service's internal generate (`TranslationModelClient`).

- Only text nodes are rewritten; every other part of the file stays. A paragraph with several formats is sent with
  `⟦1⟧…⟦/1⟧` marks; if the model breaks them, its pieces are translated one by one.
- Every segment with letters is translated or the job fails (`VERIFY_FAILED`). The output is reopened before `ok`.
- Tokens: reserve under the request's id, then finalize what was spent (also after a failure), else release. The id
  names the hold in auth-service, so it is settled once and against the day it was taken on. The model answers
  `settledReservationIds` for calls whose credit hold already wrote the usage row; they travel on the ledger line. The model port must not meter.
- Kept in the source language and reported as notes: sheet names, table and pivot column headers, chart and image
  text, Markdown code fences. Macro and signed files are refused.
- Office text parts are found through the relationships (`TEXT_RELATIONSHIPS`), then by their usual names. A DOCX whose
  body is missing is refused.
- XML is read as a stream of tokens, and `doctranslate.maxXmlElements` counts them over the whole file: the unpacked
  size alone does not bound memory.
- Right-to-left direction is set (`w:bidi`/`w:rtl`, `a:pPr rtl`, sheet view) when the text direction changes, with the
  side a paragraph is aligned to, table order (`w:bidiVisual`) and the complex twins of bold, italic and size (`w:bCs`).
  A line of digits or a link alone follows the document.
- The host scans the input before and the output after (rules/73). Limits: `settings/` (scope `doctranslate`).
