# Charts in answers

**Before:** a model could only give numbers as text or a table; a ` ```chart ` block showed as code.

**After:** that block is drawn as a bar, horizontal bar, line or donut chart on every signed-in chat surface, in the
same shape as the coding agent. Models are told the format only while `chat.richAnswersChartsEnabled` is on (seeded
off), and are told to use real numbers only and name the source.

**Why:** some answers are read faster as a picture, without any new stored data or server-side rendering.

**Unchanged:** stored content, copy and export carry the written text; public share pages show the code.
