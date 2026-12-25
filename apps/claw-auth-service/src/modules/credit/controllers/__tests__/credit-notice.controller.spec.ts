import { IS_PUBLIC_KEY } from '../../../../app/decorators/public.decorator';
import { CreditNoticeService } from '../../services/credit-notice.service';
import { CreditNoticeController } from '../credit-notice.controller';

function build(on: string[], startDate = 0): CreditNoticeController {
  // The pilot list is set, and must not count: only the main switch is read.
  const settings = {
    isEnabled: vi.fn((key: string) => Promise.resolve(on.includes(key))),
    get: vi.fn().mockResolvedValue('user-1,user-2'),
  };
  const tunables = { get: vi.fn().mockReturnValue(startDate) };
  return new CreditNoticeController(new CreditNoticeService(settings as never, tunables as never));
}

describe('CreditNoticeController', () => {
  it('answers exactly on/off and the date, nothing else', async () => {
    const answer = await build(['payg.credit.enabled'], 20270101).read();

    expect(answer).toStrictEqual({ charging: true, startDate: 20270101 });
  });

  it('never says charging is on while payg.credit.enabled is off', async () => {
    await expect(build([]).read()).resolves.toStrictEqual({ charging: false, startDate: 0 });
  });

  it('is public and keeps the usual rate limit', () => {
    const handler = CreditNoticeController.prototype.read;

    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    const skipped = [CreditNoticeController, handler].flatMap((target) =>
      Reflect.getMetadataKeys(target).filter((key) => String(key).startsWith('THROTTLER:SKIP')),
    );
    expect(skipped).toEqual([]);
  });
});
