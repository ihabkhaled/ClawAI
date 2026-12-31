import { Injectable, Logger } from '@nestjs/common';
import {
  FileAction,
  FileDestination,
  FileErrorCode,
  type FileIntent,
  FileMissing,
} from '@claw/shared-types';

import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { FileLibraryClient } from '../clients/file-library.client';
import {
  FILE_DELETE_METADATA_KEY,
  FILE_SEND_METADATA_KEY,
  FILE_TURN_METADATA_KEY,
} from '../constants/file-turn.constants';
import { FileDeleteStatus } from '../enums/file-delete-status.enum';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import { FileDeleteTokenStore } from '../repositories/file-delete-token.store';
import type {
  FileDeleteCard,
  FileDeletePreview,
  FileLibraryItem,
  OpenDelete,
} from '../types/file-library.types';
import type { FileChoiceKey } from '../types/file-turn-reply.types';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import { deleteText, saysWhich, searchOf } from '../utilities/file-library-reply.utility';
import { fileLabels } from '../utilities/file-list-label.utility';
import {
  failureText,
  fileTurnReply,
  fileTurnText,
  questionReply,
} from '../utilities/file-turn-reply.utility';
import { deleteCardOf } from '../utilities/file-turn-state.utility';
import type { InputJsonValue } from '../../../common/types/database-json.types';

/**
 * The user's stored files: finding them, deleting them after a yes, and preparing one to be sent.
 * Nothing is deleted or sent by the request itself; the token of a delete stays on the server.
 */
@Injectable()
export class FileLibraryManager {
  private readonly logger = new Logger(FileLibraryManager.name);

  constructor(
    private readonly library: FileLibraryClient,
    private readonly tokens: FileDeleteTokenStore,
    private readonly messages: ChatMessagesRepository,
  ) {}

  handle(turn: FileTurn): Promise<LinkFileReply> {
    if (turn.intent.action === FileAction.SEARCH_FILES) {
      return this.search(turn);
    }
    return turn.intent.action === FileAction.DELETE_FILES ? this.askDelete(turn) : this.send(turn);
  }

  private async search(turn: FileTurn): Promise<LinkFileReply> {
    const { locale, startedAt } = turn;
    const found = await this.library.search(turn.userId, searchOf(turn.intent.library));
    if (!found.ok) {
      return fileTurnReply(failureText(found.code, locale), startedAt);
    }
    const { items, hasMore } = found.data;
    if (items.length === 0) {
      return fileTurnReply(fileTurnText('foundNone', locale), startedAt);
    }
    const count = String(items.length);
    const text = fileTurnText('found', locale, {
      count,
      name: fileLabels(items, locale).join(', '),
    });
    return fileTurnReply(
      hasMore ? `${text} ${fileTurnText('foundMore', locale)}` : text,
      startedAt,
      { [DELIVERED_FILE_IDS_METADATA_KEY]: items.map((item) => item.fileId) },
    );
  }

  private async askDelete(turn: FileTurn): Promise<LinkFileReply> {
    const { locale, startedAt, userId } = turn;
    const target = await this.deleteTarget(turn);
    if (target === null) {
      return fileTurnReply(fileTurnText('foundNone', locale), startedAt);
    }
    const preview = await this.library.preview(userId, target);
    if (!preview.ok) {
      return fileTurnReply(failureText(preview.code, locale), startedAt);
    }
    if (preview.data.status === 'NOT_FOUND') {
      return fileTurnReply(fileTurnText('foundNone', locale), startedAt);
    }
    if (preview.data.status === 'CHOOSE') {
      return this.askWhich(turn, preview.data.items, 'deleteWhich');
    }
    return this.confirmation(turn, preview.data);
  }

  private async confirmation(
    turn: FileTurn,
    preview: Extract<FileDeletePreview, { status: 'NEEDS_CONFIRM' }>,
  ): Promise<LinkFileReply> {
    const { locale, startedAt, userId, reservation } = turn;
    const requestId = `${reservation.userMessageId}:${String(reservation.regenerateCounter)}`;
    try {
      const { confirmationToken, expiresInSeconds } = preview;
      await this.tokens.keep(userId, requestId, confirmationToken, expiresInSeconds);
    } catch (error: unknown) {
      this.logger.warn(`confirmation: ${error instanceof Error ? error.message : 'error'}`);
      return fileTurnReply(failureText(FileErrorCode.ENGINE_UNAVAILABLE, locale), startedAt);
    }
    const items = preview.items.map(({ fileId, filename, sizeBytes, extractedFiles }) => ({
      fileId,
      filename,
      sizeBytes,
      extractedFiles,
    }));
    const card: FileDeleteCard = { status: FileDeleteStatus.NEEDS_CONFIRM, items };
    return fileTurnReply(
      fileTurnText('deleteAsk', locale, { name: fileLabels(preview.items, locale).join(', ') }),
      startedAt,
      { [FILE_DELETE_METADATA_KEY]: card, [FILE_TURN_METADATA_KEY]: { requestId } },
    );
  }

  /** What the user means: files of this chat, else a name, else the files a kind or date finds. */
  private async deleteTarget(
    turn: FileTurn,
  ): Promise<{ fileIds: string[] } | { query: string } | null> {
    const named = turn.sources.flatMap((ref) => (ref.fileId === undefined ? [] : [ref.fileId]));
    if (named.length > 0) {
      return { fileIds: named };
    }
    const { library } = turn.intent;
    if (library?.name !== undefined && library.name.trim() !== '') {
      return { query: library.name };
    }
    // Never "everything": without a name there must at least be a kind or a date.
    if (!saysWhich(library)) {
      return null;
    }
    const found = await this.library.search(turn.userId, searchOf(library));
    const ids = found.ok ? found.data.items.map((item) => item.fileId) : [];
    return ids.length === 0 ? null : { fileIds: ids };
  }

  /** The browser prepares and confirms the delivery on the user's own click; chat sends nothing. */
  private async send(turn: FileTurn): Promise<LinkFileReply> {
    const { locale, startedAt, intent } = turn;
    const [ref] = turn.sources;
    if (ref?.fileId === undefined) {
      const { library } = intent;
      const found = saysWhich(library)
        ? await this.library.search(turn.userId, searchOf(library))
        : null;
      if (found?.ok === false) {
        return fileTurnReply(failureText(found.code, locale), startedAt);
      }
      const items = found?.data.items ?? [];
      const [only] = items;
      if (only !== undefined && items.length === 1) {
        return this.sendCard(intent, only.fileId, only.filename, locale, startedAt);
      }
      return items.length > 1
        ? this.askWhich(turn, items, 'askSource')
        : fileTurnReply(
            fileTurnText(found === null ? 'askSource' : 'foundNone', locale),
            startedAt,
          );
    }
    return this.sendCard(intent, ref.fileId, ref.name, locale, startedAt);
  }

  private sendCard(
    intent: FileIntent,
    fileId: string,
    name: string,
    locale: ConfirmationLocale,
    startedAt: number,
  ): LinkFileReply {
    const channel = intent.destination ?? FileDestination.EMAIL;
    const key = channel === FileDestination.DRIVE ? 'sendDrive' : 'sendEmail';
    return fileTurnReply(fileTurnText(key, locale, { name }), startedAt, {
      // The card names the file before the first click, so a wrong one is seen in time.
      [FILE_SEND_METADATA_KEY]: { fileId, channel, filename: name },
      [FILE_TURN_METADATA_KEY]: {},
    });
  }

  private askWhich(
    turn: FileTurn,
    items: readonly FileLibraryItem[],
    key: FileChoiceKey,
  ): LinkFileReply {
    const refs = items.map((item, index): FileRef => ({
      handle: `FILE${String(index + 1)}` as FileRef['handle'],
      name: item.filename,
      fileId: item.fileId,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      format: null,
      origin: FileRefOrigin.EARLIER,
    }));
    const list = fileLabels(items, turn.locale)
      .map((label, index) => `${String(index + 1)}. ${label}`)
      .join(', ');
    const question =
      key === 'deleteWhich'
        ? fileTurnText(key, turn.locale, { name: list })
        : `${fileTurnText(key, turn.locale)} ${list}`;
    const { library: _library, ...intent } = turn.intent;
    return questionReply(
      {
        kind: FilePendingKind.QUESTION,
        question,
        request: turn.request,
        intent: {
          ...intent,
          sources: [],
          ambiguity: { missing: FileMissing.SOURCE, choices: items.map((item) => item.filename) },
        },
        refs,
      },
      turn.startedAt,
    );
  }

  /**
   * The user's yes or no to an open delete, typed or clicked. The token is claimed once, so a second
   * click finds nothing; the card keeps what really happened.
   */
  async answerDelete(
    userId: string,
    open: OpenDelete,
    confirmed: boolean,
    locale: ConfirmationLocale,
  ): Promise<{ card: FileDeleteCard; text: string }> {
    const held = await this.claim(userId, open.requestId);
    const card = confirmed
      ? await this.deleteNow(userId, open.card, held)
      : { ...open.card, status: FileDeleteStatus.CANCELLED };
    const { id } = open.message;
    const metadata = {
      ...(open.message.metadata as object),
      [FILE_DELETE_METADATA_KEY]: card,
    } as unknown as InputJsonValue;
    if (held === null) {
      // Another click may hold the token: what it did is what the card says.
      const closed = await this.messages.closeFileDelete(id, metadata);
      const now = closed ? null : await this.messages.findById(id);
      const known = now === null ? card : (deleteCardOf(now) ?? card);
      return { card: known, text: deleteText(known, locale) };
    }
    await this.messages.updateMetadata(id, metadata);
    this.logger.log(`answerDelete: message=${id} status=${card.status}`);
    return { card, text: deleteText(card, locale) };
  }

  private async claim(userId: string, requestId: string): Promise<string | null> {
    try {
      return await this.tokens.claim(userId, requestId);
    } catch (error: unknown) {
      this.logger.warn(`claim: ${error instanceof Error ? error.message : 'error'}`);
      return null;
    }
  }

  private async deleteNow(
    userId: string,
    card: FileDeleteCard,
    held: string | null,
  ): Promise<FileDeleteCard> {
    if (held === null) {
      return { ...card, status: FileDeleteStatus.EXPIRED };
    }
    const result = await this.library.confirm(userId, held);
    if (!result.ok) {
      const expired = result.code === FileErrorCode.EXPIRED;
      return { ...card, status: expired ? FileDeleteStatus.EXPIRED : FileDeleteStatus.FAILED };
    }
    const { status, deleted, failed } = result.data;
    return { ...card, status, deleted, failed };
  }
}
