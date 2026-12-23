/** What the server says about a tool. A hint may raise a risk and can never lower it. */
export type ToolHints = { destructiveHint?: boolean; readOnlyHint?: boolean };

export type ClassifyToolRiskInput = {
  name: string;
  hints?: ToolHints;
  /** Tool names a person read and found to only read (from the curated seed or an admin). */
  curatedReadTools?: readonly string[];
};
