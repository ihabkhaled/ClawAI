import {
  TRANSCRIBE_CHUNK_BLOCKED_CODE,
  TRANSCRIBE_CHUNK_BLOCKED_STATUS,
  TRANSCRIBE_CHUNK_PROVIDER_REFUSED_CODE,
  TRANSCRIBE_PERMANENT_STATUSES,
} from '../constants/processing.constants';
import { transcribeRefusalSchema } from '../schemas/processing.schemas';
import type { TranscribeRefusal } from '../types/processing.types';

/** Reads a refused `transcribe-chunk` answer. A body that cannot be read leaves the status. */
export async function readTranscribeRefusal(response: Response): Promise<TranscribeRefusal> {
  const parsed = transcribeRefusalSchema.safeParse(await response.json().catch(() => null));
  const body = parsed.success ? parsed.data : undefined;
  return {
    isBlocked:
      response.status === TRANSCRIBE_CHUNK_BLOCKED_STATUS &&
      body?.code === TRANSCRIBE_CHUNK_BLOCKED_CODE,
    isPermanent: TRANSCRIBE_PERMANENT_STATUSES.includes(response.status),
    isProviderRefused: body?.code === TRANSCRIBE_CHUNK_PROVIDER_REFUSED_CODE,
    failedAttempts: body?.failedAttempts ?? [],
  };
}
