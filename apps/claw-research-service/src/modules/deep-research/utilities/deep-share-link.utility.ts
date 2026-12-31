import { AppConfig } from '../../../app/config/app.config';
import { DEEP_SHARE_TOKEN_PATTERN } from '../constants/deep-share.constants';
import { hashShareToken, shareEndsAt } from './deep-share.utility';
import type { DeepShareOwnerClient } from '../clients/deep-share-owner.client';
import type { ResearchJobShareRepository } from '../repositories/research-job-share.repository';
import type { DeepShareLive } from '../types/deep-share.types';

/**
 * The link behind a token, or null: switched off, malformed, unknown, stopped, blocked, removed, expired and a
 * suspended owner are one answer. Read from the database every time, so a stop holds on every replica at once. The
 * owner is asked about last, only for a link that is otherwise live; a suspended one's links are removed here too.
 */
export async function findLiveShare(
  shares: ResearchJobShareRepository,
  owners: DeepShareOwnerClient,
  token: string,
  isOn: boolean,
): Promise<DeepShareLive | null> {
  if (!isOn || !DEEP_SHARE_TOKEN_PATTERN.test(token)) {
    return null;
  }
  const found = await shares.findReadable(hashShareToken(token, AppConfig.get().ENCRYPTION_KEY));
  if (found === null) {
    return null;
  }
  const end = shareEndsAt(found.expiresAt, found.job.reportExpiresAt);
  if (end !== null && end <= new Date()) {
    return null;
  }
  if (await owners.isBlocked(found.job.userId)) {
    await shares.deleteByUser(found.job.userId);
    return null;
  }
  return { found, end };
}
