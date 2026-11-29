import { Injectable } from '@nestjs/common';

import { LiveExportFormat } from '../../../common/enums/live-export-format.enum';
import { baseLanguage } from '../../../common/utilities/language.utility';
import { PdfRenderClient } from '../clients/pdf-render.client';
import {
  EXPORT_FILE_EXTENSIONS,
  EXPORT_MAX_CAPTIONS,
  EXPORT_MAX_EVENTS,
  EXPORT_MIME_TYPES,
  EXPORT_PAGE_SIZE,
  PDF_MAX_MARKDOWN_CHARS,
} from '../constants/history.constants';
import type { ExportDocument, ExportedFile, SessionRowWithStream } from '../types/history.types';
import {
  buildMarkdownExport,
  buildTextExport,
  cutToLength,
  exportFileName,
  exportLabels,
} from '../utilities/history-export.utility';
import { visibleSourceUrl } from '../utilities/history-view.utility';
import { HistoryService } from './history.service';

/**
 * Builds a downloadable copy of one session's history. Nothing is stored: the bytes go straight back
 * in the response. PDF is the Markdown export rendered by file-generation-service's stateless
 * internal route (Typst), so every script and right-to-left text lays out correctly.
 */
@Injectable()
export class HistoryExportService {
  constructor(
    private readonly history: HistoryService,
    private readonly pdfRenderer: PdfRenderClient,
  ) {}

  async export(userId: string, sessionId: string, format: LiveExportFormat): Promise<ExportedFile> {
    const session = await this.history.requireOwnedSession(userId, sessionId);
    const document = await this.buildDocument(userId, sessionId, session);
    if (format === LiveExportFormat.PDF) {
      // The captions come last, so a cut at the renderer's limit loses captions before anything else.
      const markdown = cutToLength(
        buildMarkdownExport(document),
        PDF_MAX_MARKDOWN_CHARS,
        `\n\n_${exportLabels(document.language).captionsCut}_\n`,
      );
      return {
        body: await this.pdfRenderer.render(markdown, session.stream.title),
        mimeType: EXPORT_MIME_TYPES.PDF,
        fileName: exportFileName(sessionId, EXPORT_FILE_EXTENSIONS.PDF),
      };
    }
    const isMarkdown = format === LiveExportFormat.MARKDOWN;
    const text = isMarkdown ? buildMarkdownExport(document) : buildTextExport(document);
    return {
      body: Buffer.from(text, 'utf8'),
      mimeType: isMarkdown ? EXPORT_MIME_TYPES.MARKDOWN : EXPORT_MIME_TYPES.TXT,
      fileName: exportFileName(
        sessionId,
        isMarkdown ? EXPORT_FILE_EXTENSIONS.MARKDOWN : EXPORT_FILE_EXTENSIONS.TXT,
      ),
    };
  }

  /** Everything the viewer watched: cards in their language, then the spoken lines. */
  private async buildDocument(
    userId: string,
    sessionId: string,
    session: SessionRowWithStream,
  ): Promise<ExportDocument> {
    const language = baseLanguage(session.language);
    const { events, truncated } = await this.history.collectEvents(
      userId,
      sessionId,
      EXPORT_PAGE_SIZE,
      EXPORT_MAX_EVENTS,
      language ?? undefined,
    );
    const { captions, truncated: captionsTruncated } = await this.history.collectCaptions(
      userId,
      sessionId,
      language,
      EXPORT_MAX_CAPTIONS,
    );
    return {
      sessionId,
      title: session.stream.title,
      sourceKind: session.stream.sourceKind,
      sourceUrl: visibleSourceUrl(session.stream, userId),
      startedAt: session.startedAt,
      videoStartMs: session.summary ? (session.run?.startedAt.getTime() ?? null) : null,
      language: session.language,
      events,
      captions,
      captionsTruncated,
      truncated,
    };
  }
}
