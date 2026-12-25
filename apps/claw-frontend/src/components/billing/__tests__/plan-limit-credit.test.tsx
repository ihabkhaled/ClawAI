// Bought credit continues past the monthly limit only while credit is charged for the user
// (`meteringEnabled`, which auth also sets for pilot accounts). No screen may offer it otherwise.
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlanLimitCreditLink } from '@/components/billing/plan-limit-credit-link';
import { PlanLimitMessage } from '@/components/billing/plan-limit-message';
import { ChatLimitNoticeCard } from '@/components/chat/chat-limit-notice-card';
import { ApiErrorCode } from '@/enums';
import { PlanLimitMessageKey } from '@/enums/plan-limit-message-key.enum';
import { resolveChatLimitNoticeFromCode } from '@/utilities/chat-limit-notice.utility';

const state: { wallet: Record<string, unknown> | null } = { wallet: null };

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/credit/use-credit-wallet', () => ({
  useCreditWallet: () => ({ wallet: state.wallet }),
}));
vi.mock('@/components/billing/credit-dual-consumption-notice', () => ({
  CreditDualConsumptionNotice: () => null,
}));

const wallet = (over: Record<string, unknown>): Record<string, unknown> => ({
  meteringEnabled: true,
  adminBypass: false,
  freeAllowance: null,
  periodGrantMicroUsd: 1,
  purchasedMicroUsd: 0,
  ...over,
});

const t = (key: string): string => key;

function card(): void {
  const notice = resolveChatLimitNoticeFromCode(ApiErrorCode.PROVIDER_COST_BUDGET_EXCEEDED);
  if (notice === null) {
    throw new Error('expected a notice');
  }
  render(
    <>
      <ChatLimitNoticeCard notice={notice} />
      <p>
        <PlanLimitMessage messageKey={PlanLimitMessageKey.Short} t={t} />
      </p>
      <PlanLimitCreditLink t={t} />
    </>,
  );
}

describe('the monthly limit and buying credit', () => {
  beforeEach(() => {
    state.wallet = null;
  });

  it.each([
    ['charging is on', wallet({})],
    ['the user is a pilot while charging is off for others', wallet({ meteringEnabled: true })],
    ['a Free plan user with no grant', wallet({ periodGrantMicroUsd: 0 })],
  ])('offers credit when %s', (_name, value) => {
    state.wallet = value;
    card();

    expect(screen.getByText('chat.limits.planUsageBodyCredit')).toBeInTheDocument();
    expect(screen.getByText('chat.errors.planUsageLimitReachedCredit')).toBeInTheDocument();
    for (const name of ['chat.limits.addCreditCta', 'highlights.job.addCredit']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/plan?topup=open');
    }
    expect(screen.getByRole('link', { name: 'chat.limits.upgradeCta' })).toBeInTheDocument();
  });

  it.each([
    ['charging is off', wallet({ meteringEnabled: false, purchasedMicroUsd: 5 })],
    ['charging is off for a Free plan user', wallet({ meteringEnabled: false })],
    ['the wallet is not known', null],
  ])('says nothing about credit when %s', (_name, value) => {
    state.wallet = value;
    card();

    expect(screen.getByText('chat.limits.planUsageBody')).toBeInTheDocument();
    expect(screen.getByText('chat.errors.planUsageLimitReached')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'chat.limits.upgradeCta' })).toBeInTheDocument();
  });
});
