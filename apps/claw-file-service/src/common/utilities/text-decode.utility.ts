/**
 * The text of bytes that start with a UTF-16 byte order mark, without the mark; null for any other bytes. An odd
 * last byte is left out. Swapped by hand: `TextDecoder` knows `utf-16be` only in builds with full ICU.
 */
export function decodeUtf16(bytes: Buffer): string | null {
  const isLittleEndian = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (!isLittleEndian && (bytes[0] !== 0xfe || bytes[1] !== 0xff)) {
    return null;
  }
  const units = bytes.subarray(2, bytes.length - (bytes.length % 2));
  const little = isLittleEndian ? units : Buffer.from(units).swap16();
  // Half a surrogate pair becomes U+FFFD, as in UTF-8: a database or JSON reader may refuse it.
  return new TextDecoder('utf-16le', { ignoreBOM: true }).decode(little);
}

/** The words of a stored text file: UTF-16 when it says so, UTF-8 otherwise. */
export function decodeText(bytes: Buffer): string {
  return decodeUtf16(bytes) ?? bytes.toString('utf-8');
}
