import { waitBodySchema } from '../../dto/consent-request.dto';
import { InternalConsentRequestsController } from '../internal-consent-requests.controller';

const ID = '11111111-1111-4111-8111-111111111111';

describe('InternalConsentRequestsController wait (zero retention, M8)', () => {
  it('passes zero retention to the service, and false when the caller did not say', async () => {
    const service = { wait: vi.fn().mockResolvedValue({}) };
    const controller = new InternalConsentRequestsController(service as never);

    await controller.wait(ID, { userId: 'user-1', waitMs: 100, zeroRetention: true } as never);
    await controller.wait(ID, { userId: 'user-1', waitMs: 100 } as never);

    expect(service.wait).toHaveBeenNthCalledWith(1, 'user-1', ID, 100, true);
    expect(service.wait).toHaveBeenNthCalledWith(2, 'user-1', ID, 100, false);
  });

  it('the body accepts the flag as a boolean only', () => {
    const base = { userId: 'user-1', waitMs: 100 };
    expect(waitBodySchema.safeParse({ ...base, zeroRetention: true }).success).toBe(true);
    expect(waitBodySchema.safeParse({ ...base, zeroRetention: 'yes' }).success).toBe(false);
  });
});
