import type { DeepResearchMoneyView } from '@claw/shared-types';

import type { DeepResearchPause } from '@/types/deep-research.types';

export type DeepResearchMoneyBlockProps = {
  job: {
    status: string;
    pause?: DeepResearchPause | null;
    money?: DeepResearchMoneyView | null;
  };
};
