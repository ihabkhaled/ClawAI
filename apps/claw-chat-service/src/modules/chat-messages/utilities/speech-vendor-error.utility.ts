import {
  SPEECH_SECRET_SHAPES,
  SPEECH_VENDOR_MESSAGE_MAX_CHARACTERS,
} from '../constants/speech.constants';
import type { SpeechVendorErrorBody } from '../types/speech.types';

/** The vendor's `{ error: { message } }` or `{ error: "..." }`, else the body as it is. */
function vendorWords(body: Buffer): string {
  const text = body.toString('utf8');
  try {
    const parsed = JSON.parse(text) as SpeechVendorErrorBody | null;
    const nested = typeof parsed?.error === 'object' ? parsed.error.message : parsed?.error;
    return nested ?? parsed?.message ?? text;
  } catch {
    return text;
  }
}

/** Safe to log: the key, key-shaped tokens and the spoken text removed, one line, cut short. */
export function speechVendorMessage(body: Buffer, hidden: readonly string[]): string {
  let message = vendorWords(body);
  for (const value of hidden.filter((entry) => entry.length > 0)) {
    message = message.replaceAll(value, '[hidden]');
  }
  return message
    .replaceAll(SPEECH_SECRET_SHAPES, '[redacted]')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, SPEECH_VENDOR_MESSAGE_MAX_CHARACTERS);
}
