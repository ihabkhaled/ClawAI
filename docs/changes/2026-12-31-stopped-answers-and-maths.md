# 2026-12-31 - Stopped answers are marked, and maths is drawn

## What

1. A stopped answer (chat and Compare) carries `metadata.answerStopped` and shows a short line.
2. `$x$`, `$$x$$` and the bracket forms are drawn with KaTeX, loaded on demand; prices and code stay as written.

## Dependencies

`remark-math`, `rehype-katex`, `katex` (MIT). Root override pins katex to 0.18 (GHSA-238p-pmpm-9mq7 in 0.16).

## Not done

Public share pages still show maths source; lab answers carry no stopped mark; not seen in a browser.
