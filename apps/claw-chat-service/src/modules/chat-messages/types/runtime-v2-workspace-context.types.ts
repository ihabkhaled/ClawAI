export type FencedWorkspaceContext = {
  /** The instruction and the fence, ready to append to the system prompt. */
  readonly block: string;
  /** What the block costs in the window, by the same estimate the assembler uses. */
  readonly tokens: number;
  /** True when the text was cut to fit; the block says so, so nothing is dropped silently. */
  readonly cut: boolean;
};
