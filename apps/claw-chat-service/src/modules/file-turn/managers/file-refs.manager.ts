import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import type { FileManifestEntry, FileManifestPayload } from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import { GeneratedAssetClient } from '../../chat-messages/clients/generated-asset.client';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { FileLibraryClient } from '../clients/file-library.client';
import { PENDING_QUESTION_MAX_CHARS, UNKNOWN_FILE_NAME } from '../constants/file-turn.constants';
import type { FileCandidate, FileRef } from '../types/file-turn.types';
import { fileCandidates, latestUserMessage } from '../utilities/file-candidates.utility';
import { formatOfFile } from '../utilities/file-format.utility';
import { linkName } from '../utilities/file-source.utility';
import { pendingOf } from '../utilities/file-turn-state.utility';

/**
 * The files and links one turn can act on: numbered for a model to point at, resolved for the
 * platform to act on. Built the same way before routing and after it.
 */
@Injectable()
export class FileRefsManager {
  private readonly logger = new Logger(FileRefsManager.name);

  constructor(
    private readonly library: FileLibraryClient,
    private readonly generated: GeneratedAssetClient,
    @Optional() private readonly tunables?: CachedSettingsReader,
  ) {}

  /**
   * What is gone or not this user's is left out; the others keep their number. One that could not be
   * looked up stays, marked `away`: without it the request reads as one for a new file.
   */
  async collect(userId: string, messages: readonly ChatMessage[]): Promise<FileRef[]> {
    const latest = latestUserMessage(messages);
    if (latest === undefined) {
      return [];
    }
    const limit = readChatSetting(this.tunables, chatSettingsRegistry.settings.fileTurnMaxItems);
    const found = await Promise.all(
      fileCandidates(messages, latest, limit).map((candidate) => this.resolve(userId, candidate)),
    );
    return found.filter((ref): ref is FileRef => ref !== null);
  }

  /** `fileManifest` of `message.created`: names and types, never an id or a full address. */
  async manifest(userId: string, messages: readonly ChatMessage[]): Promise<FileManifestPayload> {
    const refs = await this.collect(userId, messages);
    const pending = pendingOf(messages);
    return {
      items: refs.map((ref) => this.entryOf(ref)),
      ...(pending === null
        ? {}
        : {
            pendingQuestion: `${pending.request} -> ${pending.question}`.slice(
              -PENDING_QUESTION_MAX_CHARS,
            ),
          }),
    };
  }

  private entryOf(ref: FileRef): FileManifestEntry {
    return {
      handle: ref.handle,
      name: ref.name,
      ...(ref.mimeType === undefined ? {} : { mimeType: ref.mimeType }),
      ...(ref.sizeBytes === undefined ? {} : { sizeBytes: ref.sizeBytes }),
    };
  }

  private async resolve(userId: string, candidate: FileCandidate): Promise<FileRef | null> {
    const { handle, origin, url } = candidate;
    if (url !== undefined) {
      const name = linkName(url);
      const platform = candidate.platform === true;
      const format = platform ? null : formatOfFile(name, undefined);
      return { handle, origin, url, name, format, ...(platform ? { platform } : {}) };
    }
    try {
      const fileId =
        candidate.fileId ??
        (candidate.generation === undefined
          ? null
          : await this.generated.fileIdOf(candidate.generation, userId));
      const info = fileId === null ? null : await this.library.info(fileId, userId);
      if (fileId === null || info === null) {
        return null;
      }
      const { filename: name, mimeType, sizeBytes } = info;
      return {
        handle,
        origin,
        fileId,
        name,
        mimeType,
        sizeBytes,
        format: formatOfFile(name, mimeType),
      };
    } catch (error: unknown) {
      this.logger.warn(`resolve: ${handle} - ${error instanceof Error ? error.message : 'error'}`);
      return { handle, origin, name: UNKNOWN_FILE_NAME, format: null, away: true };
    }
  }
}
