import { randomUUID } from 'node:crypto';

import { type FeatureReleaseReason, fileReservationKey } from '@claw/shared-entitlements';

import { FileStillRunningError } from '../../../common/errors';
import { currentFileJob } from '../../file-turn/utilities/file-job.utility';
import { fileTurnText } from '../../file-turn/utilities/file-turn-reply.utility';
import { MS_PER_SECOND, UNKNOWN_RUN_RETRY_MS } from '../constants/file-allowance.constants';
import type { FileRenderClient } from '../clients/file-render.client';
import type {
  FeatureSlotTaken,
  FileAllowance,
  FileFeature,
  FileHold,
  FileHoldAnswer,
  FileHoldRequest,
  FileRenderBody,
  FileRenderResult,
  FileSlot,
} from '../types/file-render.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/** The slot of a stored user turn. A turn with no row yet gets a key of its own. */
export function fileSlotOf(
  message: { id?: string | undefined; metadata?: unknown } | undefined,
  operationIndex = 0,
): FileSlot {
  const metadata = message?.metadata;
  const counter: unknown =
    typeof metadata === 'object' && metadata !== null
      ? Reflect.get(metadata, 'fileRunCounter')
      : undefined;
  return {
    userMessageId: message?.id ?? randomUUID(),
    operationIndex,
    regenerateCounter: typeof counter === 'number' && counter > 0 ? Math.floor(counter) : 0,
  };
}

/** The file an earlier run of this slot handed over, or null. Undefined: it could not be read. */
async function madeBefore(
  renderer: Pick<FileRenderClient, 'findByReservation'>,
  reservationId: string | null,
  userId: string,
): Promise<string | null | undefined> {
  if (reservationId === null) {
    return null;
  }
  try {
    return await renderer.findByReservation(reservationId, userId);
  } catch {
    return undefined;
  }
}

function holdOf(access: FileAllowance, held: FeatureSlotTaken, owner: string): FileHold {
  const { reservationId, leaseSeconds } = held;
  // Without a lease the hold has no owner to name (an older auth-service, a user who is not metered).
  const leased = typeof leaseSeconds === 'number';
  const stopLease = leased
    ? access.keepFeatureLease(reservationId, owner, leaseSeconds)
    : (): void => {};
  return {
    reservationId,
    stopLease,
    release: async (reason?: FeatureReleaseReason, code?: string) => {
      stopLease();
      const details = {
        ...(reason === undefined ? {} : { reason }),
        ...(code === undefined ? {} : { code }),
        ...(leased ? { leaseOwner: owner } : {}),
      };
      await (Object.keys(details).length === 0
        ? access.settleFeature(reservationId, 'RELEASE')
        : access.settleFeature(reservationId, 'RELEASE', details));
    },
  };
}

/** The wait a turn takes before it is delivered again. Never a reply: nothing is known to have failed. */
function stillRunning(
  leaseSeconds: number | null | undefined,
  locale: ConfirmationLocale,
): FileStillRunningError {
  const waitMs =
    typeof leaseSeconds === 'number'
      ? Math.max(1, leaseSeconds) * MS_PER_SECOND
      : UNKNOWN_RUN_RETRY_MS;
  return new FileStillRunningError(waitMs, fileTurnText('notFinished', locale));
}

/**
 * Takes the slot of one file of one run of a turn. A repeat of the turn (a restart, a second
 * delivery) is answered with the file that exists, runs in the place of a run that died, or waits
 * for one that is alive: it is never refused as already handled, and never makes the file twice.
 */
export async function holdFile(
  access: FileAllowance,
  renderer: Pick<FileRenderClient, 'findByReservation'>,
  request: FileHoldRequest,
): Promise<FileHoldAnswer> {
  const { feature, locale, slot, userId } = request;
  const owner = randomUUID();
  const held = await access.reserveFeature(userId, feature, fileReservationKey(slot), owner);
  if (!held.allowed) {
    return { state: 'LIMIT', refusal: held };
  }
  const existing = held.existing ?? null;
  if (existing === null && held.takenOver !== true) {
    return { state: 'HELD', hold: holdOf(access, held, owner) };
  }
  const generationId = await madeBefore(renderer, held.reservationId, userId);
  if (typeof generationId === 'string') {
    return { state: 'MADE', generationId };
  }
  if (existing === null) {
    // Asked for again under the same hold, the renderer answers the job it may already have.
    return { state: 'HELD', hold: holdOf(access, held, owner) };
  }
  if (existing === 'CONSUMED' && generationId === null) {
    return { state: 'GONE' };
  }
  throw stillRunning(existing === 'RESERVED' ? held.leaseSeconds : undefined, locale);
}

/**
 * Hands a file to its renderer under one allowance slot. file-generation-service consumes the slot
 * when a verified file exists and releases it when none does; here it is only given back when no job
 * was accepted. Nothing is ever consumed by chat.
 */
export async function renderWithAllowance(
  access: FileAllowance,
  renderer: Pick<FileRenderClient, 'generate' | 'findByReservation'>,
  input: Omit<FileHoldRequest, 'userId'> & { body: FileRenderBody },
): Promise<FileRenderResult> {
  const { body, feature } = input;
  const answer = await holdFile(access, renderer, { ...input, userId: body.userId });
  if (answer.state !== 'HELD') {
    return answer;
  }
  const { hold } = answer;
  if (currentFileJob()?.stopped() === true) {
    await hold.release('CANCELLED');
    return { state: 'FAILED' };
  }
  const generationId = await startRender(renderer, body, { feature, hold });
  if (generationId === null) {
    await hold.release();
    return { state: 'FAILED' };
  }
  hold.stopLease();
  return { state: 'MADE', generationId };
}

/** Starts the job that lays the file out under a held slot. Null when none was accepted. */
export async function startRender(
  renderer: Pick<FileRenderClient, 'generate' | 'findByReservation'>,
  body: FileRenderBody,
  { feature, hold }: { feature: FileFeature; hold: FileHold },
): Promise<string | null> {
  const { reservationId } = hold;
  try {
    return await renderer.generate({
      ...body,
      ...(reservationId === null ? {} : { reservationId, reservationFeature: feature }),
    });
  } catch {
    // An answer that was cut off says nothing: the job may have been accepted all the same.
    return (await madeBefore(renderer, reservationId, body.userId)) ?? null;
  }
}
