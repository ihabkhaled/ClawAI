import { describe, expect, it } from 'vitest';

import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';
import { fileErrorDetail } from '@/utilities/file-card.utility';

describe('a file job refused at the monthly usage limit (REQ-QUOTA-001)', () => {
  it('shows the plan’s usage-limit message, never a token one', () => {
    const text = fileErrorDetail('PLAN_LIMIT', { reason: 'USAGE_LIMIT' }, 'g1', englishT);

    expect(text).toBe(englishT('chat.limits.planUsageBody'));
    expect(text).not.toMatch(/token/iu);
  });
});
