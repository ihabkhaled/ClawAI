/** False for Prisma's unique-key refusal (P2002); every other failure is passed on. */
export function highlightFalseOnDuplicate(error: unknown): false {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
    return false;
  }
  throw error;
}
