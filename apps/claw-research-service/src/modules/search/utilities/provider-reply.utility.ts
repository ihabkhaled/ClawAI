import {
  PROVIDER_REPLY_UNREADABLE,
  SEARCH_REPLY_MAX_BYTES,
} from '../../../common/constants/search.constants';
import { readLimitedBody } from '../../fetch/utilities/limited-body.utility';
import type { z } from 'zod';

/** A provider's answer as text; null when it is over the limit. A timeout or reset still throws. */
export async function readReplyText(response: Response): Promise<string | null> {
  try {
    return new TextDecoder().decode(await readLimitedBody(response.body, SEARCH_REPLY_MAX_BYTES));
  } catch (error) {
    if (error instanceof Error && error.message.includes('exceeds max size')) {
      return null;
    }
    throw error;
  }
}

/** The JSON of a provider's answer; null when it is not JSON or is over the limit. */
export async function readReplyBody(response: Response): Promise<unknown> {
  const text = await readReplyText(response);
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

/** Fixed text: nothing of the provider's answer is in it. */
export function unreadableReply(provider: string): Error {
  return new Error(`${provider} ${PROVIDER_REPLY_UNREADABLE}`);
}

/** The rows that match `row`; the others (no address, not an object) are left out. */
export function usableRows<T>(rows: readonly unknown[], row: z.ZodType<T>): T[] {
  return rows.flatMap((candidate) => {
    const parsed = row.safeParse(candidate);
    return parsed.success ? [parsed.data] : [];
  });
}

/** A provider's answer, believed only as far as its shape: the envelope, then each row. */
export async function readProviderRows<T>(
  provider: string,
  response: Response,
  envelope: z.ZodType<unknown[]>,
  row: z.ZodType<T>,
): Promise<T[]> {
  const list = envelope.safeParse(await readReplyBody(response));
  if (!list.success) {
    throw unreadableReply(provider);
  }
  return usableRows(list.data, row);
}
