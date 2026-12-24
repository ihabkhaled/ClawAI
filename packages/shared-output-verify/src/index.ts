export { OutputOrigin } from './output-origin.enum';
export { textCoveragePercent } from './utilities/fidelity.utility';
export { readZip, type ZipEntry } from './utilities/zip-reader.utility';
export { OUTPUT_VERIFIERS } from './verifiers';
export { VerifyCheck } from './verify-check.enum';
export { failed, overLimit, VerifyFailure } from './verify-failure.error';
export { verifyOutput } from './verify-output';
export { WRITER_CANNOT_MARKER } from './verify.constants';
export { OUTPUT_VERIFY_SETTINGS, verifyLimitsFrom } from './verify.settings';
export type {
  ExpectedCounts,
  ExpectedOutput,
  OutputFacts,
  SourceFacts,
  StructureContext,
  StructureVerifier,
  StructureVerifiers,
  VerifyLimits,
  VerifyVerdict,
} from './verify.types';
