export type PipelineStage = {
  name: string;
  instruction: string;
  model: string;
};

export type PipelineStageResult = {
  stageName: string;
  model: string;
  output: string;
  latencyMs: number;
};

export type PipelineTemplate =
  'analyze-reason-format' | 'code-debug-review' | 'draft-critique-revise' | 'custom';

export type PipelineResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  /** True when the send asked for a file: it was answered once and no lab step ran. */
  fileAnswer?: boolean;
};
