import { CreditNoticeService } from '../credit-notice.service';

function build(charging: boolean, startDate: number) {
  const settings = { isEnabled: vi.fn().mockResolvedValue(charging), set: vi.fn() };
  const tunables = { get: vi.fn().mockReturnValue(startDate) };
  const service = new CreditNoticeService(settings as never, tunables as never);
  return { service, settings };
}

describe('CreditNoticeService', () => {
  it('says charging is off and no date by default', async () => {
    await expect(build(false, 0).service.read()).resolves.toEqual({
      charging: false,
      startDate: 0,
    });
  });

  it('gives the admin date, and only reads the switch', async () => {
    const { service, settings } = build(true, 20270101);

    await expect(service.read()).resolves.toEqual({ charging: true, startDate: 20270101 });
    expect(settings.isEnabled).toHaveBeenCalledWith('payg.credit.enabled', false);
    expect(settings.set).not.toHaveBeenCalled();
  });
});
