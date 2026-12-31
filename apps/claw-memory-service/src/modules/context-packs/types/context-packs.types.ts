import type {
  ContextPack,
  ContextPackItemType,
  ContextPackScope,
  ContextPackVisibility,
} from '../../../generated/prisma';
import type { ContextPackItem } from '../../../infrastructure/database/prisma/visible-columns.types';

export interface CreateContextPackData {
  userId: string;
  ownerUserId?: string;
  name: string;
  description?: string;
  // V2 additions
  scope?: ContextPackScope;
  scopeRef?: string;
  legacyScope?: string;
  tags?: string[];
  visibility?: ContextPackVisibility;
  color?: string;
  icon?: string;
  templateId?: string;
  pinned?: boolean;
}

export interface UpdateContextPackData {
  name?: string;
  description?: string;
  scope?: ContextPackScope;
  scopeRef?: string | null;
  tags?: string[];
  visibility?: ContextPackVisibility;
  isEnabled?: boolean;
  pausedUntil?: Date | null;
  pinned?: boolean;
  color?: string | null;
  icon?: string | null;
}

export interface AddContextPackItemData {
  contextPackId: string;
  itemType?: ContextPackItemType;
  legacyType?: string;
  content?: string;
  fileId?: string;
  url?: string;
  memoryRefId?: string;
  sortOrder?: number;
  isEnabled?: boolean;
  pinned?: boolean;
  tokenCountEstimate?: number;
}

export interface UpdateContextPackItemData {
  itemType?: ContextPackItemType;
  content?: string | null;
  fileId?: string | null;
  url?: string | null;
  memoryRefId?: string | null;
  sortOrder?: number;
  isEnabled?: boolean;
  pinned?: boolean;
  tokenCountEstimate?: number;
}

export interface ContextPackFilters {
  userId: string;
  search?: string;
  scope?: ContextPackScope;
  scopeRef?: string;
  visibility?: ContextPackVisibility;
  enabledOnly?: boolean;
}

export type ContextPackWithItems = ContextPack & {
  items: ContextPackItem[];
};

/** One pack as chat-service needs it: enabled items only, never another user's. */
export type ChatPackItem = {
  id: string;
  itemType: ContextPackItemType;
  content: string;
};

export type ChatPack = {
  id: string;
  name: string;
  /** True when included by scope (USER, or THREAD for this thread), not by id. */
  autoApplied: boolean;
  items: ChatPackItem[];
};

export type ChatPacksBundle = {
  packs: ChatPack[];
};

export type SavePackFromChatResult = {
  created: boolean;
  packId: string;
  name: string;
};

/** One pack a chat can offer as "add it here" — enough to label a button. */
export type ChatPackOption = {
  id: string;
  name: string;
  itemCount: number;
  updatedAt: Date;
};

export type AddItemFromChatResult = {
  packId: string;
  itemId: string;
  name: string;
};
