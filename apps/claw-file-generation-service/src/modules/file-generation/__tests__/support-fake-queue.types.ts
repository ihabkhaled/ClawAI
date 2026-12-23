export type FakeRow = Record<string, unknown> & {
  id: string;
  userId: string;
  status: string;
  kind: string;
  startedAt: Date | null;
  updatedAt: Date;
  assets: Array<Record<string, unknown>>;
};
export type FakeEvent = { id: string; generationId: string; payloadJson?: Record<string, unknown> };
