import { readZip } from '../utilities/zip-reader.utility';
import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import type { StructureVerifier } from '../verify.types';

/** Every entry is read and tested. Entry content is data and is never parsed further here. */
export const verifyZip: StructureVerifier = async (bytes, { limits, signal }) => {
  const entries = await readZip(bytes, limits, signal);
  if (!entries.some((entry) => entry.data.length > 0)) {
    throw failed(VerifyCheck.EMPTY);
  }
  // The bundle's README holds the writer's whole answer: that is what the substance checks read.
  const readme = entries.find((entry) => entry.name === 'README.md');
  return {
    text: readme?.data.toString('utf-8') ?? '',
    hasVisual: true,
    entries: entries.map((entry) => entry.name),
  };
};
