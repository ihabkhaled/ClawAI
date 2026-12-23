import {
  OUTPUT_VERIFY_SETTINGS,
  OutputOrigin,
  type VerifyLimits,
  verifyOutput,
} from '@claw/shared-output-verify';

import { FileFormat, FileGenerationKind } from '../../../generated/prisma';
import { EXISTING_TEXT_PROVIDERS, KIND_FORMATS } from '../constants/render-kind.constants';
import {
  type FileOutputVerifier,
  type FileVerificationInput,
  type FileVerificationResult,
} from '../types/file-generation-queue.types';
import { contractFormat } from '../utilities/render-kind.utility';
import { type FileGenerationSettings } from './file-generation-settings';

/**
 * Reopens a finished file with the shared verifier. What a model wrote is also judged as an answer
 * (cut off, a refusal, the request handed back, a blank to fill in); text that already existed is not.
 */
export class SharedFileOutputVerifier implements FileOutputVerifier {
  constructor(private readonly settings: FileGenerationSettings) {}

  async verify(input: FileVerificationInput): Promise<FileVerificationResult> {
    // Calendars, subtitles, pictures and the like: their own builders reopened them before returning.
    if (!KIND_FORMATS[FileGenerationKind.DOCUMENT].includes(input.format)) {
      return { ok: true };
    }
    const written =
      input.kind === FileGenerationKind.DOCUMENT && !EXISTING_TEXT_PROVIDERS.has(input.provider);
    const verdict = await verifyOutput(
      input.buffer,
      {
        format: contractFormat(input.format),
        origin: written ? OutputOrigin.WRITER : OutputOrigin.CONVERT,
        requestText: input.prompt,
        // Source code holds `// ...` and `{{name}}` of its own.
        allowPlaceholders: input.format === FileFormat.ZIP,
      },
      this.settings.valuesOf<VerifyLimits>({ settings: OUTPUT_VERIFY_SETTINGS }),
    );
    return verdict.ok
      ? { ok: true }
      : { ok: false, code: verdict.errorCode, params: verdict.errorParams ?? {} };
  }
}
