import { type InstallToolsOutcome as SharedOutcome } from '@claw/shared-types';

import { InstallToolsOutcomeKind } from '../../../../common/enums/install-tools-outcome-kind.enum';

/** The kinds the web and the extension are told about; a kind added here and not there stops this compiling. */
const SHARED_KINDS: Record<SharedOutcome['kind'], true> = {
  STORED: true,
  NO_USABLE_TOOLS: true,
  NOT_SIGNED_IN: true,
  UNAVAILABLE: true,
};

describe('InstallToolsOutcome contract', () => {
  it('says every kind this service can answer in the shared type', () => {
    const answered = Object.values(InstallToolsOutcomeKind).sort();
    expect(Object.keys(SHARED_KINDS).sort()).toEqual(answered);
  });
});
