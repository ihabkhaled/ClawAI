import { FileFormat, FileGenerationKind } from '../../../generated/prisma';

/** What each renderer writes. A pair that is not here is refused; nothing falls back to TXT. */
export const KIND_FORMATS: Readonly<Record<FileGenerationKind, readonly FileFormat[]>> = {
  [FileGenerationKind.DOCUMENT]: [
    FileFormat.TXT,
    FileFormat.MD,
    FileFormat.PDF,
    FileFormat.DOCX,
    FileFormat.CSV,
    FileFormat.JSON,
    FileFormat.HTML,
    FileFormat.XLSX,
    FileFormat.PPTX,
    FileFormat.ZIP,
  ],
  // TXT is only the text of a source file (DOCX, ODT, RTF, EPUB, SRT or VTT).
  [FileGenerationKind.NICHE]: [
    FileFormat.ICS,
    FileFormat.VCF,
    FileFormat.SRT,
    FileFormat.VTT,
    FileFormat.IPYNB,
    FileFormat.TEX,
    FileFormat.EPUB,
    FileFormat.STL,
    FileFormat.ODT,
    FileFormat.RTF,
    FileFormat.TXT,
  ],
  [FileGenerationKind.VISUAL]: [FileFormat.SVG, FileFormat.PNG, FileFormat.PDF],
  [FileGenerationKind.PROJECT]: [FileFormat.ZIP],
  [FileGenerationKind.TRANSLATION]: [
    FileFormat.DOCX,
    FileFormat.XLSX,
    FileFormat.PPTX,
    FileFormat.SRT,
    FileFormat.VTT,
    FileFormat.TXT,
    FileFormat.MD,
  ],
};

/** The order a bare format looks for its renderer: a PDF is a document unless a kind says otherwise. */
export const DEFAULT_KIND_ORDER: readonly FileGenerationKind[] = [
  FileGenerationKind.DOCUMENT,
  FileGenerationKind.NICHE,
  FileGenerationKind.VISUAL,
];

/** Formats written straight from Markdown text; the other niche formats need a JSON spec. */
export const TEXT_NICHE_FORMATS: readonly FileFormat[] = [
  FileFormat.EPUB,
  FileFormat.ODT,
  FileFormat.RTF,
];

/** What an answer can be exported as without a model. */
export const EXPORT_FORMATS: readonly FileFormat[] = [
  ...KIND_FORMATS[FileGenerationKind.DOCUMENT],
  ...TEXT_NICHE_FORMATS,
];

/** Providers whose text already existed (an export, the content of a link), so it is not judged as an answer. */
export const EXISTING_TEXT_PROVIDERS: ReadonlySet<string> = new Set(['EXPORT', 'CLAW']);

// invariant(wire): request shape, above the largest project.maxGenerationRounds plus its repairs.
export const PROJECT_MAX_BATCHES = 40;
