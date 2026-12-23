import { FileErrorCode, FileFormat, FileLossNote } from '@claw/shared-types';

import { SUBTITLE_FORMATS } from '../constants/niche.constants';
import { SPEC_BUILDERS } from '../constants/spec-builders.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { NicheBuild, NicheSettingValues } from '../types/niche.types';
import { bookFromText, buildEpub } from './epub.utility';
import { buildOdt, zipDocumentText } from './office-text.utility';
import { buildRtf, rtfToText } from './rtf.utility';
import { zipBounds } from './spec.utility';
import { convertCues, subtitlesToText } from './subtitle.utility';
import { markdownDocument, plainDocument } from './text-document.utility';
import { cleanText, decodeText } from './text.utility';

/** A model's JSON content spec to a verified file. */
export async function buildFromSpec(
  format: FileFormat,
  source: string,
  values: NicheSettingValues,
): Promise<NicheBuild> {
  const builder = SPEC_BUILDERS.get(format);
  if (builder === undefined) {
    throw new NicheError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  return builder(source, values);
}

/**
 * Existing text or an answer as EPUB, ODT or RTF, with no model. Markdown is laid out; in a plain text
 * file `#` and `*` are characters.
 */
export async function buildFromText(
  format: FileFormat,
  bytes: Buffer,
  values: NicheSettingValues,
  input: FileFormat = FileFormat.MD,
): Promise<NicheBuild> {
  const text = cleanText(decodeText(bytes));
  if (text.trim() === '') {
    throw NicheError.corrupt(NicheReason.EMPTY);
  }
  if (format === FileFormat.EPUB) {
    return buildEpub(bookFromText(text, values.maxChapters), values.maxChapters, zipBounds(values));
  }
  const document = input === FileFormat.TXT ? plainDocument(text) : markdownDocument(text);
  return format === FileFormat.ODT ? buildOdt(document, zipBounds(values)) : buildRtf(document);
}

export function convertSubtitles(
  output: FileFormat,
  bytes: Buffer,
  values: NicheSettingValues,
): NicheBuild {
  return SUBTITLE_FORMATS.includes(output)
    ? convertCues(bytes, output, values.maxCues)
    : subtitlesToText(bytes, values.maxCues);
}

export async function extractDocumentText(
  input: FileFormat,
  bytes: Buffer,
  values: NicheSettingValues,
): Promise<NicheBuild> {
  const text =
    input === FileFormat.RTF
      ? rtfToText(bytes)
      : await zipDocumentText(bytes, input as 'docx' | 'odt' | 'epub', zipBounds(values));
  if (text.trim() === '') {
    throw NicheError.corrupt(NicheReason.EMPTY);
  }
  return {
    bytes: Buffer.from(`${cleanText(text).trimEnd()}\n`, 'utf8'),
    lossNotes: [FileLossNote.LAYOUT, FileLossNote.FORMATTING],
  };
}
