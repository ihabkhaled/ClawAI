import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';

/** No absolute path, drive letter, backslash, `..`, control character or repeated name. */
export function assertSafeNames(names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    const unsafe =
      name.length === 0 ||
      name.startsWith('/') ||
      name.includes('\\') ||
      /^[a-z]:/iu.test(name) ||
      /\p{Cc}/u.test(name) ||
      name.split('/').includes('..') ||
      seen.has(name);
    if (unsafe) {
      throw failed(VerifyCheck.UNSAFE_PATH);
    }
    seen.add(name);
  }
}
