import { FileErrorCode, FileFormat, FileLossNote } from '@claw/shared-types';

import { FileGenerationKind } from '../../../generated/prisma';
import { documentTranslationSettings, type DocumentTranslator } from '../../document-translation';
import {
  maxNicheInputBytes,
  nicheFormatSettings,
  type NicheSettingValues,
  runNicheBuild,
} from '../../niche-formats';
import { projectBundleSettings, type ProjectLimits, runProjectBuild } from '../../project-bundle';
import { renderVisual, type VisualFormat, type VisualLimits, visualsSettings } from '../../visuals';
import { type SourceFileClient } from '../clients/source-file.client';
import { fileRenderSettings } from '../constants/file-render.settings';
import { FileJobError } from '../errors/file-job.error';
import { type FileGenerationSettings } from '../services/file-generation-settings';
import { type FileGenerationRecord } from '../types/file-generation.types';
import {
  type RenderedFile,
  type RenderOptions,
  type RenderRunners,
  type SourceFile,
} from '../types/file-render-job.types';
import { type FileRenderLimits } from '../types/file-render.types';
import { documentTitleFromFilename } from '../utilities/file-asset.utility';
import { contentFormatOf, contractFormat } from '../utilities/render-kind.utility';
import { tokenHoldId } from '../utilities/job-hold.utility';
import { type FileExecutionManager } from './file-execution.manager';

/**
 * One job to one renderer, by `kind`. Every renderer gets the admin's current limits and the job's
 * signal, and its expected failures keep their code and numbers.
 */
export class FileRenderManager {
  constructor(
    private readonly documents: Pick<FileExecutionManager, 'convert'>,
    private readonly settings: FileGenerationSettings,
    private readonly sources: Pick<SourceFileClient, 'load'>,
    private readonly translator: Pick<DocumentTranslator, 'translate'>,
    private readonly runners: RenderRunners = {
      niche: runNicheBuild,
      project: runProjectBuild,
      visual: renderVisual,
    },
  ) {}

  async render(
    job: FileGenerationRecord,
    attempt: Date,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const options = (job.renderOptions ?? {}) as RenderOptions;
    switch (job.kind) {
      case FileGenerationKind.DOCUMENT:
        return this.renderDocument(job, signal);
      case FileGenerationKind.NICHE:
        return this.renderNiche(job, options, signal);
      case FileGenerationKind.VISUAL:
        return this.renderPicture(job, options, signal);
      case FileGenerationKind.PROJECT:
        return this.renderProject(job, options, signal);
      case FileGenerationKind.TRANSLATION:
        return this.renderTranslation(job, options, attempt, signal);
    }
  }

  private async renderDocument(
    job: FileGenerationRecord,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const buffer = await this.documents.convert(
      job.content ?? '',
      job.format,
      job.title ?? documentTitleFromFilename(job.filename),
      this.settings.valuesOf<FileRenderLimits>(fileRenderSettings),
      signal,
    );
    return { buffer };
  }

  private async renderNiche(
    job: FileGenerationRecord,
    options: RenderOptions,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const values = this.settings.valuesOf<NicheSettingValues>(nicheFormatSettings);
    const source = await this.sourceOf(
      job,
      options,
      (format) => maxNicheInputBytes(format, values),
      signal,
    );
    const result = await this.runners.niche(
      {
        input:
          source?.format ??
          contentFormatOf({
            format: job.format,
            ...(options.contentFormat === undefined
              ? {}
              : { contentFormat: options.contentFormat }),
          }),
        output: contractFormat(job.format),
        bytes: source?.bytes ?? Buffer.from(job.content ?? '', 'utf8'),
        values,
      },
      signal,
    );
    if (!result.ok) {
      throw new FileJobError(result.errorCode, result.errorParams);
    }
    const { notes, timeZones } = result;
    return {
      buffer: Buffer.from(result.bytes),
      lossNotes: result.lossNotes,
      ...(notes.length === 0
        ? {}
        : { info: { notes, ...(timeZones === undefined ? {} : { timeZones }) } }),
    };
  }

  private async renderPicture(
    job: FileGenerationRecord,
    options: RenderOptions,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const limits = this.settings.valuesOf<VisualLimits>(visualsSettings);
    const data = await this.sourceOf(job, options, () => limits.maxDataBytes, signal);
    if (data !== undefined && data.format !== FileFormat.CSV) {
      throw new FileJobError(FileErrorCode.UNSUPPORTED_SOURCE);
    }
    const { files, skippedRows, emojiRemoved } = await this.runners.visual(job.content ?? '', {
      formats: [String(contractFormat(job.format)) as VisualFormat],
      csv: data?.bytes.toString('utf8'),
      limits,
      signal,
    });
    return {
      buffer: files[0]?.bytes ?? Buffer.alloc(0),
      ...(emojiRemoved ? { lossNotes: [FileLossNote.FORMATTING] } : {}),
      ...(skippedRows > 0 ? { info: { skippedRows } } : {}),
    };
  }

  private async renderProject(
    job: FileGenerationRecord,
    options: RenderOptions,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const limits = this.settings.valuesOf<ProjectLimits>(projectBundleSettings);
    const base = await this.sourceOf(job, options, () => limits.maxZipBytes, signal);
    if (base !== undefined && base.format !== FileFormat.ZIP) {
      throw new FileJobError(FileErrorCode.UNSUPPORTED_SOURCE);
    }
    const { batches = [], ...projectOptions } = options.project ?? {};
    const result = await this.runners.project(
      {
        manifestText: job.content ?? '',
        batches,
        baseZip: base?.bytes,
        options: projectOptions,
        limits,
      },
      signal,
    );
    if (!result.ok) {
      const { errorCode, issues, params, reason } = result;
      throw new FileJobError(errorCode, { ...params, reason }, { issues });
    }
    return { buffer: Buffer.from(result.zip), info: { project: result.report } };
  }

  private async renderTranslation(
    job: FileGenerationRecord,
    options: RenderOptions,
    attempt: Date,
    signal: AbortSignal,
  ): Promise<RenderedFile> {
    const maxBytes = this.settings.get(documentTranslationSettings.settings.maxInputBytes);
    const source = await this.sourceOf(job, options, () => maxBytes, signal);
    const format = contractFormat(job.format);
    // A translation keeps the format of its source.
    if (source !== undefined && source.format !== format) {
      throw new FileJobError(FileErrorCode.UNSUPPORTED_SOURCE);
    }
    const result = await this.translator.translate({
      bytes: source?.bytes ?? Buffer.from(job.content ?? '', 'utf8'),
      format,
      targetLanguage: options.targetLanguage ?? '',
      userId: job.userId,
      requestId: tokenHoldId(job.id, attempt),
      writer: { provider: job.provider, model: job.model },
      signal,
    });
    if (!result.ok) {
      throw new FileJobError(result.errorCode, result.errorParams);
    }
    const { notes } = result.report;
    return { buffer: result.output, ...(notes.length === 0 ? {} : { info: { notes } }) };
  }

  private async sourceOf(
    job: FileGenerationRecord,
    { sourceFileId }: RenderOptions,
    maxBytesFor: (format: FileFormat) => number,
    signal: AbortSignal,
  ): Promise<SourceFile | undefined> {
    return sourceFileId === undefined
      ? undefined
      : this.sources.load(sourceFileId, job.userId, maxBytesFor, signal);
  }
}
