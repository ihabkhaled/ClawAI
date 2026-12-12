/** Words for text that used to be written in English inside components and utilities. */
export type UiTextLocaleTranslation = {
  /** A generated file's progress, by the status chat-service reports. */
  fileStatus: {
    queued: string;
    starting: string;
    generatingContent: string;
    converting: string;
    finalizing: string;
    failed: string;
    timedOut: string;
    cancelled: string;
    completed: string;
    preparing: string;
  };
  /** The research line of a message's details. `{workflow}` is the workflow name, `{count}` a number. */
  researchWorkflow: string;
  researchWorkflowItems: string;
  /** An approval card's risk badge. `{label}` is the translated risk, `{policy}` the policy name. */
  riskSummary: string;
  riskSummaryWithPolicy: string;
  /** The spoken name of a local model's quality badge. `{label}` is the tier. */
  qualityTierLabel: string;
  showDetails: string;
  hideDetails: string;
  /** A connector model's release stage, by the lowercase code the connector API sends. */
  modelLifecycle: { ga: string; preview: string; deprecated: string; beta: string };
  /** What a local model is assigned to; several role codes share one word. */
  modelRole: {
    routing: string;
    chatting: string;
    reasoning: string;
    coding: string;
    fileGeneration: string;
    thinking: string;
    imageGeneration: string;
  };
  /** Connector sign-in methods that are words (OAuth 2.0 is a protocol name and stays as written). */
  authType: { apiKey: string; none: string };
  /** The router registry's quality grade, with its letter kept in brackets. */
  qualityTier: { S: string; A: string; B: string; C: string; D: string };
};
