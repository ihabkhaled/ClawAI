import { fileRenderSettings } from '../constants/file-render.settings';
import type { FileRenderLimits } from '../types/file-render.types';

/** The seeded values, for a caller without a settings reader. */
export function defaultFileRenderLimits(): FileRenderLimits {
  const { settings } = fileRenderSettings;
  return {
    zipMaxFiles: settings.zipMaxFiles.default,
    zipMaxEntryBytes: settings.zipMaxEntryBytes.default,
    zipMaxTotalBytes: settings.zipMaxTotalBytes.default,
    zipMaxPathChars: settings.zipMaxPathChars.default,
    xlsxMaxSheets: settings.xlsxMaxSheets.default,
    deckMaxSlides: settings.deckMaxSlides.default,
    deckMaxLinesPerSlide: settings.deckMaxLinesPerSlide.default,
    deckMaxCharsPerSlide: settings.deckMaxCharsPerSlide.default,
    deckMaxTableRowsPerSlide: settings.deckMaxTableRowsPerSlide.default,
    deckMaxCodeLinesPerSlide: settings.deckMaxCodeLinesPerSlide.default,
    pdfTimeoutMs: settings.pdfTimeoutMs.default,
    pdfHeapMb: settings.pdfHeapMb.default,
    pdfMaxProcessMb: settings.pdfMaxProcessMb.default,
    csvBomEnabled: settings.csvBomEnabled.default,
    refuseTruncatedEnabled: settings.refuseTruncatedEnabled.default,
  };
}
