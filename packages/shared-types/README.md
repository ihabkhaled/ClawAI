## Audio input fields (2026-11-29)

`ModelCostRates.audioInputPerMillionMicroUsd` (optional; absent = the input rate),
`TokenUsage.audioPromptTokens` (subset of the prompt) and `RawTokenBreakdown.audioInputTokens` (disjoint
from `inputTokens`). All optional, so older callers and rows are unchanged.
