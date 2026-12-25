import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PlanUsageNote } from '@/components/billing/plan-usage-note';
import { en } from '@/lib/i18n/locales/en';

describe('PlanUsageNote', () => {
  it('says that the token numbers are an upper bound', () => {
    render(<PlanUsageNote t={(key: string): string => key} />);

    expect(screen.getByText('marketing.pricing.tokenCeiling')).toBeTruthy();
  });

  it('names no amount', () => {
    expect(en.marketing.pricing.tokenCeiling).not.toMatch(/[\d$]/u);
  });
});
