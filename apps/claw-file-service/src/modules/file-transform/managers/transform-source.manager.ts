import { join } from 'node:path';

import { readJobSettings } from '@claw/shared-convert';
import { CachedSettingsReader } from '@claw/shared-settings';
import { FileErrorCode, FileOrigin } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import { readStoredFile } from '../../../common/utilities';
import { writeStagedFile } from '../../../common/utilities/file-storage.utility';
import { detectMimeTypeFromBytes } from '../../../common/utilities/file-type-detection.utility';
import { wholeFileMemoryBudget } from '../../../common/utilities/whole-file-memory-budget.utility';
import { FileSecurityManager } from '../../files/managers/file-security.manager';
import { FilesRepository } from '../../files/repositories/files.repository';
import type { OwnerFileView } from '../../files/types/owner-file-view.types';
import { readProvenance } from '../../files/utilities/file-provenance.utility';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { TRANSFORM_SCAN_NAME } from '../constants/file-transform.constants';
import type { FileTransformDto } from '../dto/file-transform.dto';
import type {
  InlineText,
  LoadedSources,
  TransformRefusal,
  TransformSource,
} from '../types/file-transform.types';
import { formatMime } from '../utilities/format-lookup.utility';
import { refusalOf } from '../utilities/output-failure.utility';
import { sourceFormat } from '../utilities/source-format.utility';
import { refuse } from '../utilities/transform-refusal.utility';

/** Turns the ids and texts of a request into scanned inputs with a proven format. */
@Injectable()
export class TransformSourceManager {
  private readonly logger = new Logger(TransformSourceManager.name);

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly fileSecurityManager: FileSecurityManager,
    private readonly settings: CachedSettingsReader,
  ) {}

  /** Every check that reads no bytes comes first, for all files, so a refusal costs nothing. */
  async load(request: FileTransformDto, directory: string): Promise<LoadedSources> {
    const rows: OwnerFileView[] = [];
    for (const { fileId } of request.sources) {
      const row = await this.filesRepository.findById(fileId, { metadataOnly: true });
      // Someone else's file answers exactly like one that does not exist.
      if (row?.userId !== request.userId) {
        return refuse(FileErrorCode.SOURCE_MISSING);
      }
      const problem = this.rowProblem(row);
      if (problem !== null) {
        return problem;
      }
      rows.push(row);
    }
    const tooMuch = this.sizeProblem(request, rows);
    if (tooMuch !== null) {
      return tooMuch;
    }
    const pending = [
      ...rows.map((row) => () => this.storedSource(row)),
      ...request.texts.map((text, index) => () => this.textSource(text, index, directory)),
    ];
    const sources: TransformSource[] = [];
    for (const read of pending) {
      const source = await read();
      if ('ok' in source) {
        return source;
      }
      sources.push(source);
    }
    return { ok: true, sources };
  }

  private rowProblem(row: OwnerFileView): TransformRefusal | null {
    if (row.retentionExpiresAt !== null && row.retentionExpiresAt.getTime() <= Date.now()) {
      return refuse(FileErrorCode.EXPIRED);
    }
    const isPlatformMedia = readProvenance(row.provenance).origin === FileOrigin.PLATFORM;
    const { transformPlatformSourcesEnabled } = fileSettingsRegistry.settings;
    return isPlatformMedia && !this.settings.get(transformPlatformSourcesEnabled)
      ? refuse(FileErrorCode.PROTECTED_CONTENT)
      : null;
  }

  private sizeProblem(
    { texts }: FileTransformDto,
    rows: readonly OwnerFileView[],
  ): TransformRefusal | null {
    const { maxInputBytes, maxInputFiles } = readJobSettings(this.settings);
    const files = rows.length + texts.length;
    const bytes =
      rows.reduce((sum, row) => sum + row.sizeBytes, 0) +
      texts.reduce((sum, text) => sum + Buffer.byteLength(text.content), 0);
    const checks: [string, number, number][] = [
      ['inputFiles', files, maxInputFiles],
      ['inputBytes', bytes, maxInputBytes],
    ];
    const over = checks.find(([, got, max]) => got > max);
    return over === undefined
      ? null
      : refuse(FileErrorCode.LIMIT_EXCEEDED, { limit: over[0], got: over[1], max: over[2] });
  }

  private async storedSource(row: OwnerFileView): Promise<TransformSource | TransformRefusal> {
    try {
      return await wholeFileMemoryBudget.run(row.sizeBytes, () => this.scannedRow(row));
    } catch (error: unknown) {
      const refusal = refusalOf(error);
      if (refusal === null) {
        this.logger.error(`storedSource: fileId=${row.id} could not be read from storage`);
      }
      return refusal ?? refuse(FileErrorCode.SOURCE_MISSING);
    }
  }

  private async scannedRow(row: OwnerFileView): Promise<TransformSource | TransformRefusal> {
    const { filename, mimeType, storagePath } = row;
    const bytes = await readStoredFile(storagePath);
    if (bytes.length === 0) {
      return refuse(FileErrorCode.SOURCE_CORRUPT);
    }
    await this.fileSecurityManager.assertClean(TRANSFORM_SCAN_NAME, mimeType, bytes);
    const detected = await detectMimeTypeFromBytes(bytes);
    const format = sourceFormat(detected, { filename, mimeType, bytes });
    return format === null
      ? refuse(FileErrorCode.UNSUPPORTED_SOURCE)
      : {
          path: storagePath,
          format,
          bytes: bytes.length,
          name: filename,
          provenance: readProvenance(row.provenance),
        };
  }

  private async textSource(
    { content, format, name }: InlineText,
    index: number,
    directory: string,
  ): Promise<TransformSource | TransformRefusal> {
    const bytes = Buffer.from(content, 'utf8');
    try {
      await this.fileSecurityManager.assertClean(TRANSFORM_SCAN_NAME, formatMime(format), bytes);
    } catch (error: unknown) {
      const refusal = refusalOf(error);
      if (refusal === null) {
        throw error;
      }
      return refusal;
    }
    const path = join(directory, `text-${String(index)}.${format}`);
    await writeStagedFile(path, bytes);
    return {
      path,
      format,
      bytes: bytes.length,
      name: name ?? `text-${String(index + 1)}.${format}`,
      provenance: { origin: FileOrigin.UPLOAD },
    };
  }
}
