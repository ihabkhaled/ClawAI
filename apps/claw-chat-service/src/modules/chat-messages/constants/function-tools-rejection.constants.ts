// invariant(wire): the statuses a provider uses to say the model takes no function tools (OpenRouter answers 404).
export const FUNCTION_TOOLS_REJECTION_STATUSES: readonly number[] = [400, 404, 422];

// invariant(wire): the sentences that say it. Each needs both halves, the tools and the lack of support, so a schema
// error inside one tool ("tools[0].function.parameters: invalid") is not read as a model without tools.
export const FUNCTION_TOOLS_REJECTION_PATTERNS: readonly RegExp[] = [
  /no endpoints found that support tool/iu,
  /(?:does not|doesn't|do not|cannot|not) support (?:the )?[`'"]?(?:tools?|function)\b/iu,
  /[`'"]?(?:tools?|tool[_ -]?choice|tool[_ -]?(?:use|calling)|function[_ -]?calling)[`'"]? (?:is|are) (?:not (?:supported|enabled|available)|unsupported)/iu,
];
