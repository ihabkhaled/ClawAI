/**
 * One routed turn this replica is working on, as the shutdown sees it. The fields are plain flags: the
 * turn's own code and the shutdown both read and set them, and nothing here waits on anything.
 */
export type LiveTurn = {
  messageId: string;
  threadId: string;
  /** True while this delivery only waits for another delivery's run (lease) to end: it answers nothing. */
  waiting: boolean;
  /** True from the moment the turn's generation slot is asked for, granted or not. */
  generationStarted: boolean;
  /** True when the process hands the delivery back: nothing more is started or written for it. */
  abandoned: boolean;
  /** Frees the lease so another replica may take the turn over at once; safe to call twice. */
  releaseRun: () => Promise<void>;
};
