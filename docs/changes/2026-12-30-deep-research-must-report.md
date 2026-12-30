# Deep research must end with a report

Date: 2026-12-30. Evidence: [QA record](../qa-evidence/2026-12-30-deep-research-must-report.md).

Before: a report not written within 30 minutes left a job with no report; a release restarted the writing from zero.
"Use in a new chat" opened a chat that held nothing about the research. The start form announced 150 searches whatever
was typed, and did not say the job also stops at a spending limit.
After: a writer that is still working is waited for, a stopped one is asked again and continues from its finished
sections, and a job with sources always shows at least a source-list report (not charged). The new chat opens with the
question and the report, and its sources reach every later turn. The form announces the typed number and the limit.
Money: no price or cap changed. A source-list report releases the job, as before.
Settings added: `research.deepHandover.maxWindowMinutes`, `chat.deepResearchSectionRetryDelayMs`,
`chat.deepResearchDeliveryHoldMs`. `chat.deepResearchSectionRetries` default 1 to 3.
Checked on a local stack with a local model: the report finished after chat-service was stopped mid-write. Not proven
on a deployed build.
