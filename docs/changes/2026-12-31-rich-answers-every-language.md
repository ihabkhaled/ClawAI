# 2026-12-31: rich answers read correctly in Chinese, Japanese and right-to-left text

Before:

- `**注意：**这是` and similar bold beside Chinese or Japanese punctuation showed the stars.
- A bare web address followed by `。`, `、`, `，`, `،` or `؟` took the rest of the sentence into the link.
- A question, option or chart label in Arabic or Persian that opens with a Latin word was laid out left to right.
- In a right-to-left chart, a value with a Latin unit was painted unit first (`ms 25.5`); in the values list an Arabic
  unit was painted before its number.

After: a small remark plugin (`lib/markdown/remark-cjk.ts`, chat and shared pages) draws that bold and ends a bare
address at the sentence's punctuation; questions, chart labels and notes and the audio prompt use
`resolveTextDirection`; a chart value is a `<bdi>` with no forced side.

Why not a new dependency (`remark-cjk-friendly`): the two cases models write fit in one bounded, dependency-free
plugin. Bold that holds other formatting and is left unparsed stays as typed.

Not changed: the web draws no maths (formulas show as written); only the coding agent does.

Stale when: the Markdown engine handles CJK emphasis and bare addresses itself, or the web draws maths.
