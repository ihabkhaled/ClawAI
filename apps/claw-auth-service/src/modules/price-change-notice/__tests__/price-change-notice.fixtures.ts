import { BillingIntervalKind, UserLanguagePreference } from '../../../generated/prisma';
import type { NoticeCandidate, NoticePriceVersion } from '../types/price-change-notice.types';

export const NOW = new Date('2027-01-10T00:00:00.000Z');
export const daysFromNow = (days: number): Date => new Date(NOW.getTime() + days * 86_400_000);

export function version(over: Partial<NoticePriceVersion> = {}): NoticePriceVersion {
  return {
    id: 'v-old',
    billingInterval: BillingIntervalKind.MONTHLY,
    currency: 'USD',
    amountMinor: 500,
    creditPercentBps: 5000,
    monthlyBaseMinor: 500,
    createdAt: new Date('2026-06-01T00:00:00.000Z'),
    createdByUserId: 'admin-1',
    ...over,
  };
}

export const raised = version({
  id: 'v-new',
  amountMinor: 700,
  monthlyBaseMinor: 700,
  creditPercentBps: 4000,
  createdAt: new Date('2027-01-05T00:00:00.000Z'),
});

export function candidate(over: Partial<NoticeCandidate> = {}): NoticeCandidate {
  return {
    assignmentId: 'a-1',
    subscriptionId: 'sub-1',
    userId: 'u-1',
    email: 'person@example.test',
    firstName: 'Pat',
    locale: UserLanguagePreference.EN,
    planId: 'p-1',
    planName: 'Starter',
    planCreditPercentBps: 4000,
    startsAt: daysFromNow(-20),
    validUntil: daysFromNow(10),
    pinned: version(),
    ...over,
  };
}
