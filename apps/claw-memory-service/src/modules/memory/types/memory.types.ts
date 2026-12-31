import type {
  MemoryRetention,
  MemoryScope,
  MemorySensitivity,
  MemorySource,
  MemoryTextOrigin,
  MemoryType,
} from '../../../generated/prisma';
import type { MemoryRecord } from '../../../infrastructure/database/prisma/visible-columns.types';
import type { MemorySort } from '../dto/list-memories-query.dto';

export interface CreateMemoryData {
  userId: string;
  type: MemoryType;
  content: string;
  sourceThreadId?: string;
  sourceMessageId?: string;
  // V2 additions
  scope?: MemoryScope;
  scopeRef?: string;
  tags?: string[];
  category?: string;
  priority?: number;
  confidence?: number;
  source?: MemorySource;
  sensitivity?: MemorySensitivity;
  textOrigin?: MemoryTextOrigin | null;
  retentionPolicy?: MemoryRetention;
  expiresAt?: Date;
  pinned?: boolean;
  provenanceJson?: Record<string, unknown>;
}

export interface UpdateMemoryData {
  type?: MemoryType;
  content?: string;
  isEnabled?: boolean;
  scope?: MemoryScope;
  scopeRef?: string | null;
  tags?: string[];
  category?: string | null;
  priority?: number;
  retentionPolicy?: MemoryRetention;
  expiresAt?: Date | null;
  sensitivity?: MemorySensitivity;
  pinned?: boolean;
  pausedUntil?: Date | null;
}

/** The create fields that do not depend on the sensitivity verdict. */
export type CreateMemoryBaseData = Omit<
  CreateMemoryData,
  'content' | 'sensitivity' | 'provenanceJson'
>;

/** What an edit writes for the guarded fields; an absent field is left as stored. */
export interface GuardedMemoryEdit {
  content?: string;
  sensitivity?: MemorySensitivity;
}

/** The parts of a `message.completed` event extraction reads. */
export interface CompletedTurn {
  userId: string;
  threadId: string;
  messageId: string;
  userContent: string;
  assistantContent: string;
  textOrigin: MemoryTextOrigin | null;
}

export interface MemoryFilters {
  userId: string;
  type?: MemoryType;
  isEnabled?: boolean;
  search?: string;
  scope?: MemoryScope;
  scopeRef?: string;
  source?: MemorySource;
  sensitivity?: MemorySensitivity;
  tag?: string;
  category?: string;
  pinnedOnly?: boolean;
  sort?: MemorySort;
}

export type MemoryRecordResult = MemoryRecord;

export type OllamaGenerateResponse = {
  response: string;
  model: string;
  done: boolean;
};

export type ExtractedMemory = {
  type: MemoryType;
  content: string;
  confidence?: number;
  reason?: string;
};

export type SaveMemoryFromChatResult = {
  memory: MemoryRecord;
  /** False when this chat message had already saved it (a retry). */
  created: boolean;
};
