import { MemoryTextOrigin } from '../../../generated/prisma';

/** The stored origin for what a sender said about the text. Anything but a yes or a no is not known. */
export function textOriginOf(outsideText: unknown): MemoryTextOrigin | null {
  if (typeof outsideText !== 'boolean') return null;
  return outsideText ? MemoryTextOrigin.OUTSIDE : MemoryTextOrigin.OWN;
}
