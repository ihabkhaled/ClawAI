import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { builtinTarget } from '../../../runtime/__tests__/runtime-fixtures';
import { CALL, HASH, OWNER, requestRow } from '../../__tests__/consent-card-fixtures';
import { optionsFor } from '../../utilities/to-consent-view.utility';
import { ConsentFlowManager } from '../consent-flow.manager';

const READ_TARGET = builtinTarget({ riskLevel: RiskLevel.READ, toolName: 'search' });
const BODY = { toolName: 'search', callId: CALL, conversationId: 'thread-1' } as never;

function build(chatGrant: boolean) {
  const requests = { consume: vi.fn(), findOwned: vi.fn(), open: vi.fn() };
  const grants = {
    exists: vi.fn().mockResolvedValue(chatGrant),
    hasConfirmedDestructive: vi.fn().mockResolvedValue(false),
  };
  return { flow: new ConsentFlowManager(requests as never, grants as never), grants };
}

describe('the consent card for a first READ of a connected account', () => {
  it('offers allow once, allow in this chat and always allow, like a write', () => {
    const row = requestRow({ riskLevel: RiskLevel.READ, installId: 'install-1' } as never);

    expect(optionsFor(row)).toEqual({
      allowChat: true,
      always: true,
      alwaysNeedsConfirmation: false,
    });
  });

  it('offers no chat choice without a conversation', () => {
    const row = requestRow({
      riskLevel: RiskLevel.READ,
      installId: 'install-1',
      conversationId: null,
    } as never);

    expect(optionsFor(row).allowChat).toBe(false);
  });

  it('counts an allow-in-this-chat grant as a yes for a READ in that chat', async () => {
    const { flow, grants } = build(true);

    const review = await flow.review(OWNER, BODY, READ_TARGET, HASH);

    expect(review.extraGrant).toBe(true);
    expect(grants.exists).toHaveBeenCalledWith(
      expect.objectContaining({ userId: OWNER, conversationId: 'thread-1', toolName: 'search' }),
    );
  });

  it('does not count a grant for a READ the user already always-allowed (nothing extra to find)', async () => {
    const { flow, grants } = build(true);

    const review = await flow.review(OWNER, BODY, { ...READ_TARGET, consentGranted: true }, HASH);

    expect(review.extraGrant).toBe(false);
    expect(grants.exists).not.toHaveBeenCalled();
  });

  it('finds no grant in another chat', async () => {
    const { flow } = build(false);

    expect((await flow.review(OWNER, BODY, READ_TARGET, HASH)).extraGrant).toBe(false);
  });
});
