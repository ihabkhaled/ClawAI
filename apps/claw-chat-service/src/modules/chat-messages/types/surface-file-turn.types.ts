import type { PluginRef } from './plugin-tools.types';

export type SurfaceFileTurnRequest = {
  userId: string;
  /** Absent on a run with no chat yet: one is opened only when a file answer has to be stored. */
  threadId?: string | undefined;
  openThread: () => Promise<string>;
  content: string;
  fileIds?: string[] | undefined;
  pluginRefs?: readonly PluginRef[] | undefined;
};

/** What a surface send carries that the file step reads. */
export type SurfaceFileSend = Pick<SurfaceFileTurnRequest, 'content' | 'fileIds' | 'pluginRefs'>;

/** The surface's answer when the send was a file request: nothing to poll, the thread holds the reply. */
export type SurfaceFileTurnAnswer = {
  messageId: string;
  threadId: string;
  prompt: string;
  fileAnswer: true;
};

/** Who a turn is read for. `threadId` is absent on a run with no chat yet. */
export type SurfaceTurnReader = Pick<SurfaceFileTurnRequest, 'userId' | 'threadId'>;
