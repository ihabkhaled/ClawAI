import type { ClawEffortProfile } from '@claw/shared-types';

/** What a Runtime V2 run's first user message holds for the loop. */
export type RuntimeV2RunCarriers = {
  readonly readOnly: boolean;
  readonly workspaceContext?: string;
  /** A plain question a person typed, in a read-only run. */
  readonly chatTurn?: true;
  /** A chat question whose client shows a permission card for a change in a connected app. */
  readonly approvalCards?: true;
  /** The model effort the user chose for this run. */
  readonly effortProfile?: ClawEffortProfile;
  /** Research was asked for and the run has nothing from the web. */
  readonly noWebResults?: true;
  /** Research was asked for by a run that can write, so it was not run. */
  readonly webResearchWithheld?: true;
  /** The client asks before changes, so links and large files may be read for this run. */
  readonly outsideReading?: true;
  /** Notes read from the run's oversized attachments, by file id. */
  readonly fileNotes?: Readonly<Record<string, string>>;
};
