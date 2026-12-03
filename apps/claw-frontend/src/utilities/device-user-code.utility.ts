import { DEVICE_USER_CODE_PATTERN } from '@/constants/device.constants';

/**
 * The device sign-in code from the `?code=` of the pairing link, or null when it is missing or is not
 * `ABCD-EFGH` once trimmed and upper-cased. The value comes from a link anyone can craft, and it is shown
 * on the confirmation screen, so anything else (long text, bidi controls, markup) is dropped.
 */
export function normalizeDeviceUserCode(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const code = raw.trim().toUpperCase();
  return DEVICE_USER_CODE_PATTERN.test(code) ? code : null;
}
