export type SubTask = {
  title: string;
  instruction: string;
  category: string;
};

export type SubTaskResult = {
  title: string;
  instruction: string;
  category: string;
  result: string;
  provider: string;
  model: string;
  latencyMs: number;
};

export type TaskDecompositionResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  /** True when the send asked for a file: it was answered once and no lab step ran. */
  fileAnswer?: boolean;
};
