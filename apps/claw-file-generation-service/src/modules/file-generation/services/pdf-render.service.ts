import { Injectable, Optional, UnprocessableEntityException } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { convertToPdf } from '../adapters/pdf.adapter';
import { fileRenderSettings } from '../constants/file-render.settings';
import { type FileRenderLimits } from '../types/file-render.types';
import { FileGenerationSettings } from './file-generation-settings';

/**
 * Stateless Markdown → PDF for other services (live-service history export, ADR-221).
 * Nothing is stored and no generation row is written; the caller streams the bytes.
 */
@Injectable()
export class PdfRenderService {
  private readonly settings: FileGenerationSettings;

  constructor(@Optional() settingsReader?: CachedSettingsReader) {
    this.settings = new FileGenerationSettings(settingsReader);
  }

  async render(content: string, title: string | null): Promise<Buffer> {
    try {
      return await convertToPdf(
        content,
        title,
        this.settings.valuesOf<FileRenderLimits>(fileRenderSettings),
      );
    } catch {
      throw new UnprocessableEntityException('PDF_RENDER_FAILED');
    }
  }
}
