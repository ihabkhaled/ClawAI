import { FileFormat } from '@claw/shared-types';

import {
  bookSpecSchema,
  calendarSpecSchema,
  contactsSpecSchema,
  notebookSpecSchema,
  stlSpecSchema,
  subtitleSpecSchema,
  texSpecSchema,
  textDocumentSpecSchema,
} from '../schemas/niche-spec.schemas';
import type { SpecBuilder } from '../types/niche.types';
import { buildEpub } from '../utilities/epub.utility';
import { buildIcs } from '../utilities/ics.utility';
import { buildNotebook } from '../utilities/ipynb.utility';
import { buildOdt } from '../utilities/office-text.utility';
import { buildRtf } from '../utilities/rtf.utility';
import { buildStl } from '../utilities/stl.utility';
import { buildSubtitles } from '../utilities/subtitle.utility';
import { plainDocument } from '../utilities/text-document.utility';
import { buildTex } from '../utilities/tex.utility';
import { parseSpec, zipBounds } from '../utilities/spec.utility';
import { buildVcf } from '../utilities/vcf.utility';

export const SPEC_BUILDERS: ReadonlyMap<FileFormat, SpecBuilder> = new Map<FileFormat, SpecBuilder>(
  [
    [
      FileFormat.ICS,
      (source, values) => buildIcs(parseSpec(calendarSpecSchema, source), values.maxEvents),
    ],
    [
      FileFormat.VCF,
      (source, values) => buildVcf(parseSpec(contactsSpecSchema, source), values.maxContacts),
    ],
    [
      FileFormat.SRT,
      (source, values) =>
        buildSubtitles(parseSpec(subtitleSpecSchema, source).cues, FileFormat.SRT, values.maxCues),
    ],
    [
      FileFormat.VTT,
      (source, values) =>
        buildSubtitles(parseSpec(subtitleSpecSchema, source).cues, FileFormat.VTT, values.maxCues),
    ],
    [
      FileFormat.IPYNB,
      (source, values) => buildNotebook(parseSpec(notebookSpecSchema, source), values.maxCells),
    ],
    [
      FileFormat.TEX,
      (source, values) => buildTex(parseSpec(texSpecSchema, source), values.maxTexChars),
    ],
    [
      FileFormat.EPUB,
      (source, values) =>
        buildEpub(parseSpec(bookSpecSchema, source), values.maxChapters, zipBounds(values)),
    ],
    [FileFormat.STL, (source, values) => buildStl(parseSpec(stlSpecSchema, source), values)],
    [
      FileFormat.ODT,
      (source, values) => {
        const { text, title, language } = parseSpec(textDocumentSpecSchema, source);
        return buildOdt(plainDocument(text, title, language), zipBounds(values));
      },
    ],
    [
      FileFormat.RTF,
      (source) => {
        const { text, title, language } = parseSpec(textDocumentSpecSchema, source);
        return buildRtf(plainDocument(text, title, language));
      },
    ],
  ],
);
