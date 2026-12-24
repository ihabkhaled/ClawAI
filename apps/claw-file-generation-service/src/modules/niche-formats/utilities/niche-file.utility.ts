import { FileErrorCode, FileFormat, type FileOp } from '@claw/shared-types';

import { LimitUnit } from '../../../common/enums';
import {
  DOCUMENT_INPUTS,
  SPEC_OUTPUTS,
  SUBTITLE_FORMATS,
  TEXT_OUTPUTS,
} from '../constants/niche.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type {
  NicheBuild,
  NicheRequest,
  NicheResult,
  NicheSettingValues,
  NicheSwitch,
} from '../types/niche.types';
import {
  buildFromSpec,
  buildFromText,
  convertSubtitles,
  extractDocumentText,
} from './niche-build.utility';
import { decodeText } from './text.utility';

const SWITCHES: ReadonlyMap<FileFormat, NicheSwitch> = new Map<FileFormat, NicheSwitch>([
  [FileFormat.SRT, 'subtitlesEnabled'],
  [FileFormat.VTT, 'subtitlesEnabled'],
  [FileFormat.ICS, 'calendarEnabled'],
  [FileFormat.VCF, 'contactsEnabled'],
  [FileFormat.IPYNB, 'notebookEnabled'],
  [FileFormat.TEX, 'texEnabled'],
  [FileFormat.EPUB, 'epubEnabled'],
  [FileFormat.STL, 'stlEnabled'],
  [FileFormat.ODT, 'documentsEnabled'],
  [FileFormat.RTF, 'documentsEnabled'],
  [FileFormat.TXT, 'documentsEnabled'],
]);

export function supportsNiche(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (op !== null) {
    return false;
  }
  if (input === FileFormat.JSON) {
    return SPEC_OUTPUTS.includes(output);
  }
  if (input === FileFormat.TXT || input === FileFormat.MD) {
    return TEXT_OUTPUTS.includes(output);
  }
  if (SUBTITLE_FORMATS.includes(input)) {
    return output !== input && (output === FileFormat.TXT || SUBTITLE_FORMATS.includes(output));
  }
  return DOCUMENT_INPUTS.includes(input) && output === FileFormat.TXT;
}

export function maxNicheInputBytes(input: FileFormat, values: NicheSettingValues): number {
  return DOCUMENT_INPUTS.includes(input) ? values.maxDocumentBytes : values.maxInputBytes;
}

async function build({ input, output, bytes, values }: NicheRequest): Promise<NicheBuild> {
  // Bytes that crossed a thread boundary arrive as a plain Uint8Array.
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (input === FileFormat.JSON) {
    return buildFromSpec(output, decodeText(source), values);
  }
  if (input === FileFormat.TXT || input === FileFormat.MD) {
    return buildFromText(output, source, values, input);
  }
  return SUBTITLE_FORMATS.includes(input)
    ? convertSubtitles(output, source, values)
    : extractDocumentText(input, source, values);
}

async function checkedBuild(request: NicheRequest): Promise<NicheBuild> {
  const { input, output, bytes, values } = request;
  if (!supportsNiche(input, null, output)) {
    throw new NicheError(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  // Subtitle to TXT follows the subtitle switch, not the document one.
  const name = SUBTITLE_FORMATS.includes(input) ? 'subtitlesEnabled' : SWITCHES.get(output);
  if (name === undefined || Reflect.get(values, name) !== true) {
    throw new NicheError(FileErrorCode.ENGINE_UNAVAILABLE, { reason: NicheReason.DISABLED });
  }
  const limit = maxNicheInputBytes(input, values);
  if (bytes.length > limit) {
    throw NicheError.limit(limit, bytes.length, LimitUnit.BYTES);
  }
  const built = await build(request);
  if (built.bytes.length > values.maxOutputBytes) {
    throw NicheError.limit(values.maxOutputBytes, built.bytes.length, LimitUnit.BYTES);
  }
  return built;
}

/** One source to one verified file, inside every limit. Never throws. */
export async function buildNicheFile(request: NicheRequest): Promise<NicheResult> {
  try {
    const { bytes, notes = [], timeZones, lossNotes = [] } = await checkedBuild(request);
    return {
      ok: true,
      bytes,
      notes,
      ...(timeZones === undefined ? {} : { timeZones }),
      lossNotes,
    };
  } catch (error) {
    return error instanceof NicheError
      ? { ok: false, errorCode: error.code, errorParams: error.params }
      : { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED, errorParams: {} };
  }
}
