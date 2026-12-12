/** What a batch removal reports, the shape of a Prisma `deleteMany` result. */
export type BatchCount = { count: number };

export type AccountDeletionCounts = {
  memories: number;
  suggestions: number;
  usages: number;
  auditLogs: number;
  preferences: number;
  packs: number;
  packUsages: number;
  packAttachments: number;
  embeddings: number;
};
