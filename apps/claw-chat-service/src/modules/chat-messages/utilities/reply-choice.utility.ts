import type { CachedSettingsReader } from '@claw/shared-settings';

import { type ChatMessage, MessageRole, type Prisma } from '../../../generated/prisma';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  CAN_PICK_REPLY_METADATA_KEY,
  REPLY_CHOICE_METADATA_KEY,
  REPLY_CHOICE_MIN_LANES,
} from '../constants/reply-choice.constants';
import { ReplyChoiceState } from '../enums/reply-choice-state.enum';
import type { ComparisonLane, ReplyChoiceReader } from '../types/reply-choice.types';

export function isReplyChoiceOn(settings: CachedSettingsReader | undefined): boolean {
  return readChatSetting(settings, chatSettingsRegistry.settings.replyChoiceEnabled);
}

/** The comparison an answer belongs to, or null for any other message. */
export function comparisonLaneOf(
  message: Pick<ChatMessage, 'role' | 'metadata'>,
): ComparisonLane | null {
  const { metadata } = message;
  if (
    message.role !== MessageRole.ASSISTANT ||
    typeof metadata !== 'object' ||
    metadata === null ||
    Array.isArray(metadata) ||
    metadata['parallelExecution'] !== true
  ) {
    return null;
  }
  const groupId = metadata['parallelGroupId'];
  return typeof groupId === 'string' && groupId.length > 0
    ? { groupId, isCompleted: metadata['status'] === 'completed' }
    : null;
}

/**
 * The extra `where` that leaves out the answers the user did not pick; `{}` when the switch is off or nothing was
 * picked. The ids are looked up first because a JSON `NOT` in SQL also drops every row that has no such key.
 */
export async function withoutUnusedReplies(
  client: ReplyChoiceReader,
  settings: CachedSettingsReader | undefined,
  scope: Prisma.ChatMessageWhereInput,
): Promise<Prisma.ChatMessageWhereInput> {
  if (!isReplyChoiceOn(settings)) {
    return {};
  }
  const unused = await client.chatMessage.findMany({
    where: {
      ...scope,
      metadata: { path: [REPLY_CHOICE_METADATA_KEY], equals: ReplyChoiceState.NOT_CHOSEN },
    },
    select: { id: true },
  });
  return unused.length === 0 ? {} : { id: { notIn: unused.map((row) => row.id) } };
}

/**
 * A page of the transcript (newest first) as the web reads it. Every lane stays in it, so an unused answer can still
 * be read. On: the finished lanes of a comparison nothing follows are marked as pickable. Off: no trace of a choice.
 */
export function projectReplyChoices(
  newestFirst: readonly ChatMessage[],
  enabled: boolean,
  isNewestPage: boolean,
): ChatMessage[] {
  if (!enabled) {
    return newestFirst.map(withoutReplyChoice);
  }
  const [newest] = newestFirst;
  const openGroup =
    isNewestPage && newest !== undefined ? comparisonLaneOf(newest)?.groupId : undefined;
  if (openGroup === undefined) {
    return [...newestFirst];
  }
  const firstOther = newestFirst.findIndex((row) => comparisonLaneOf(row)?.groupId !== openGroup);
  const laneCount = firstOther === -1 ? newestFirst.length : firstOther;
  return laneCount < REPLY_CHOICE_MIN_LANES
    ? [...newestFirst]
    : newestFirst.map((row, index) => (index < laneCount ? asPickable(row) : row));
}

function asPickable(message: ChatMessage): ChatMessage {
  return comparisonLaneOf(message)?.isCompleted === true
    ? {
        ...message,
        metadata: {
          ...(message.metadata as Prisma.JsonObject),
          [CAN_PICK_REPLY_METADATA_KEY]: true,
        },
      }
    : message;
}

function withoutReplyChoice(message: ChatMessage): ChatMessage {
  const { metadata } = message;
  if (
    typeof metadata !== 'object' ||
    metadata === null ||
    Array.isArray(metadata) ||
    !Object.hasOwn(metadata, REPLY_CHOICE_METADATA_KEY)
  ) {
    return message;
  }
  return {
    ...message,
    metadata: Object.fromEntries(
      Object.entries(metadata).filter(([key]) => key !== REPLY_CHOICE_METADATA_KEY),
    ),
  };
}
