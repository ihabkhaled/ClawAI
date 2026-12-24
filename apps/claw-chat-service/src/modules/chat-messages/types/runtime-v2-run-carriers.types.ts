/** What a Runtime V2 run's first user message holds for the loop. */
export type RuntimeV2RunCarriers = {
  readonly readOnly: boolean;
  readonly workspaceContext?: string;
};
