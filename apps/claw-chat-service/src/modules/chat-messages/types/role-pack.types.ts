export type RolePack = 'coding-team' | 'research-team' | 'marketing-team' | 'legal-team';

export type RoleMember = {
  role: string;
  instruction: string;
  model: string;
};

export type RoleMemberResult = {
  role: string;
  model: string;
  output: string;
  latencyMs: number;
};

export type RolePackResponse = {
  messageId: string;
  threadId: string;
  /** True when the send picked Deep research: the job started, the models answer when its sources are ready. */
  deepResearch?: boolean;
  /** True when the send asked for a file: it was answered once and no lab step ran. */
  fileAnswer?: boolean;
};
