// invariant(wire): the statuses a provider uses to refuse a request body it cannot accept (bad tool, tool not allowed).
export const VENDOR_TOOL_REJECTION_STATUSES: readonly number[] = [400, 403, 404, 422];

// invariant(wire): the names a provider uses in a refusal that is about one of the vendor tools we add. A refusal that
// names none of them is left to the ordinary failure path.
export const VENDOR_TOOL_REJECTION_PATTERN =
  /web[_ -]?search|web[_ -]?fetch|code[_ -]?execution|code[_ -]?interpreter|google[_ -]?search|url[_ -]?context|server[_ -]?tool/iu;
