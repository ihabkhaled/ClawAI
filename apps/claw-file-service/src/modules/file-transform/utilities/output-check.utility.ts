import {
  failed,
  OUTPUT_VERIFIERS,
  type OutputFacts,
  OutputOrigin,
  overLimit,
  type StructureContext,
  type StructureVerifiers,
  VerifyCheck,
  VerifyFailure,
  type VerifyLimits,
  verifyOutput,
} from '@claw/shared-output-verify';
import { FileFormat } from '@claw/shared-types';

import { validateMagicBytes } from '../../../common/utilities/file-validator.utility';
import { imageSize } from '../../../common/utilities/image-normalization.utility';
import {
  inspectMarkedPackage,
  isMarkedPackageMimeType,
} from '../../../common/utilities/marked-package-check.utility';
import { readyPdfReaders } from '../../../common/utilities/pdf-readers.utility';
import { TEXT_FORMATS } from '../constants/file-transform.constants';
import { formatMime } from './format-lookup.utility';
import { ACTIVE_SVG, DECODED_IMAGES, OWN_SIGNATURES } from '../constants/output-check.constants';

async function assertSignature(bytes: Buffer, format: FileFormat): Promise<void> {
  const own = OWN_SIGNATURES.get(format);
  const isRight =
    own === undefined
      ? (await validateMagicBytes(bytes, formatMime(format))).valid
      : bytes.subarray(0, own.length).equals(own);
  if (!isRight) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
}

function verifySvg(text: string): void {
  if (!/<svg[\s>]/iu.test(text)) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  if (ACTIVE_SVG.test(text)) {
    throw failed(VerifyCheck.CORRUPT, { reason: 'active_content' });
  }
}

async function verifyPlainText(bytes: Buffer, context: StructureContext): Promise<OutputFacts> {
  const { format } = context.expected;
  await assertSignature(bytes, format);
  // The shared check of a plain text: it decodes, and it holds something.
  const facts = await OUTPUT_VERIFIERS[FileFormat.TXT]?.(bytes, context);
  if (facts === undefined) {
    throw failed(VerifyCheck.CORRUPT);
  }
  if (format !== FileFormat.SVG) {
    return facts;
  }
  verifySvg(facts.text);
  return { ...facts, hasVisual: true };
}

async function verifyBinary(
  bytes: Buffer,
  { expected: { format } }: StructureContext,
): Promise<OutputFacts> {
  await assertSignature(bytes, format);
  const mimeType = formatMime(format);
  if (isMarkedPackageMimeType(mimeType) && !inspectMarkedPackage(bytes, mimeType).valid) {
    throw failed(VerifyCheck.CORRUPT);
  }
  if (DECODED_IMAGES.has(format)) {
    const { width, height } = await imageSize(bytes);
    if (width === 0 || height === 0) {
      throw failed(VerifyCheck.EMPTY);
    }
  }
  return { text: '', hasVisual: true };
}

async function verifyPdf(bytes: Buffer, context: StructureContext): Promise<OutputFacts> {
  await readyPdfReaders();
  const facts = await OUTPUT_VERIFIERS[FileFormat.PDF]?.(bytes, context);
  return facts ?? verifyBinary(bytes, context);
}

/** The document checks of the shared package, and one of the two above for every other format. */
function verifiers(): StructureVerifiers {
  const others = Object.values(FileFormat).map((format) => [
    format,
    TEXT_FORMATS.has(format) ? verifyPlainText : verifyBinary,
  ]);
  return { ...Object.fromEntries(others), ...OUTPUT_VERIFIERS, [FileFormat.PDF]: verifyPdf };
}

/**
 * Whether a file the worker made may be handed over; throws `VerifyFailure` when not. The worker
 * reopened it already, but the process that decodes hostile files is not the one to trust with the
 * last word.
 *
 * `isOpaque`: the content cannot be judged here (it is locked with a new password) or is not ours to
 * judge (the user's own file taken out of an archive). Then only its type and size are proved.
 */
export async function assertOutput(
  bytes: Buffer,
  format: FileFormat,
  isOpaque: boolean,
  limits: VerifyLimits,
): Promise<void> {
  if (isOpaque) {
    if (bytes.length > limits.maxBytes) {
      throw overLimit(limits.maxBytes, bytes.length, 'bytes');
    }
    await assertSignature(bytes, format);
    return;
  }
  const expected = { format, origin: OutputOrigin.CONVERT };
  const verdict = await verifyOutput(bytes, expected, limits, verifiers());
  if (!verdict.ok) {
    throw new VerifyFailure(verdict.errorCode, verdict.errorParams ?? {});
  }
}
