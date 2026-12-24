import {
  extractProviderErrorMessage,
  readProviderHttpStatus,
} from '../../image-generation/adapter.utilities/provider-error.utility';
import {
  AUDIO_SECRET_SHAPES,
  AUDIO_VENDOR_MESSAGE_MAX_CHARACTERS,
} from '../constants/audio-failure.constants';

/** An audio call asks for bytes, so the vendor's JSON error arrives as bytes too. */
function decodedBody(body: unknown): unknown {
  if (!(body instanceof ArrayBuffer) && !Buffer.isBuffer(body)) {
    return body;
  }
  const text = Buffer.from(body as ArrayBuffer).toString('utf8');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: text };
  }
}

/**
 * The same failure with the vendor's own words readable and safe to log or store: decoded,
 * the key, key-shaped tokens and the spoken text removed, one line, cut short.
 */
export function readableVendorError(
  error: unknown,
  hidden: readonly string[],
): { status: number | undefined; message: string; error: unknown } {
  const status = readProviderHttpStatus(error);
  if (status === undefined) {
    return { status, message: extractProviderErrorMessage(error), error };
  }
  const raw = (error as { response?: { data?: unknown } }).response?.data;
  let message = extractProviderErrorMessage({
    response: { status, data: decodedBody(raw) },
  });
  for (const value of hidden.filter((entry) => entry.length > 0)) {
    message = message.replaceAll(value, '[hidden]');
  }
  message = message
    .replaceAll(AUDIO_SECRET_SHAPES, '[redacted]')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, AUDIO_VENDOR_MESSAGE_MAX_CHARACTERS);
  return { status, message, error: { response: { status, data: { message } } } };
}
