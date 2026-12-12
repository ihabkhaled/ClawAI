const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const UINT64_MASK = 0xffffffffffffffffn;
const HASH_HEX_LENGTH = 16;

/**
 * FNV-1a, 64 bit, over the UTF-8 bytes. Not a security hash: it only tells two canonical
 * setting texts apart, and it runs unchanged in a browser and in Node.
 */
export function hashSettingText(text: string): string {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of new TextEncoder().encode(text)) {
    hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & UINT64_MASK;
  }
  return hash.toString(16).padStart(HASH_HEX_LENGTH, '0');
}
