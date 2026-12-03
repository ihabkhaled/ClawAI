import { ApiErrorCode } from '@/enums/api-error-code.enum';

/**
 * Whether an error body is the server's "change your password first" refusal (ADR-265): a 403 with
 * this one code in `errorCode` and `code`. A blob request (a download) carries its body as a Blob.
 */
export async function isPasswordChangeRefusal(status: unknown, body: unknown): Promise<boolean> {
  if (status !== 403) {
    return false;
  }
  const data = typeof Blob !== 'undefined' && body instanceof Blob ? await readJson(body) : body;
  if (data === null || typeof data !== 'object') {
    return false;
  }
  const { code, errorCode } = data as { code?: unknown; errorCode?: unknown };
  return (errorCode ?? code) === ApiErrorCode.PASSWORD_CHANGE_REQUIRED;
}

async function readJson(blob: Blob): Promise<unknown> {
  try {
    return JSON.parse(await blob.text()) as unknown;
  } catch {
    return null;
  }
}
