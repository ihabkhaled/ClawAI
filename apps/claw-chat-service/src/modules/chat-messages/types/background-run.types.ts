/** Where running lab runs are written down, so a process that is killed leaves a trace. */
export type BackgroundRunJournal = {
  /** True when the run was written. Never throws. */
  open: (runId: string, threadId: string) => Promise<boolean>;
  /** Never throws. */
  close: (runId: string) => Promise<void>;
};

export type TrackedBackgroundRun = {
  id: string;
  threadId: string;
  recorded: Promise<boolean>;
};
