import { FileErrorCode } from '@claw/shared-types';

import { assertFidelity } from './utilities/fidelity.utility';
import { assertSubstance } from './utilities/substance.utility';
import { VerifyCheck } from './verify-check.enum';
import { failed, overLimit, VerifyFailure } from './verify-failure.error';
import { verifyLimitsFrom } from './verify.settings';
import { OUTPUT_VERIFIERS } from './verifiers';
import type {
  ExpectedOutput,
  OutputFacts,
  StructureVerifiers,
  VerifyLimits,
  VerifyVerdict,
} from './verify.types';

async function check(
  bytes: Buffer,
  expected: ExpectedOutput,
  limits: VerifyLimits,
  verifiers: StructureVerifiers,
  signal: AbortSignal,
): Promise<OutputFacts> {
  const verifier = verifiers[expected.format];
  if (verifier === undefined) {
    throw new VerifyFailure(FileErrorCode.UNSUPPORTED_FORMAT, { format: expected.format });
  }
  if (bytes.length === 0) {
    throw failed(VerifyCheck.EMPTY);
  }
  if (bytes.length > limits.maxBytes) {
    throw overLimit(limits.maxBytes, bytes.length, 'bytes');
  }
  const facts = await verifier(bytes, { expected, limits, signal });
  assertSubstance(facts, expected, limits);
  await assertFidelity(facts, expected, limits, signal);
  return facts;
}

/**
 * Whether a finished file may be handed to the user. Never throws: a verifier that crashes or runs
 * out of time means "not ok". It proves the file opens and holds something; it does not replace the
 * security scan (rules/73). Large files are checked in slices, so the host keeps serving and the
 * timeout can fire. Only one JSON file or one XML part is still parsed in a single step, which the
 * size limits bound.
 */
export async function verifyOutput(
  bytes: Buffer,
  expected: ExpectedOutput,
  limits: VerifyLimits = verifyLimitsFrom(),
  verifiers: StructureVerifiers = OUTPUT_VERIFIERS,
): Promise<VerifyVerdict> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new VerifyFailure(FileErrorCode.TIMEOUT, { limit: limits.timeoutMs }));
    }, limits.timeoutMs);
  });
  try {
    const work = check(bytes, expected, limits, verifiers, controller.signal);
    return { ok: true, facts: await Promise.race([work, deadline]) };
  } catch (error) {
    const failure = error instanceof VerifyFailure ? error : failed(VerifyCheck.CORRUPT);
    return { ok: false, errorCode: failure.errorCode, errorParams: failure.errorParams };
  } finally {
    clearTimeout(timer);
  }
}
