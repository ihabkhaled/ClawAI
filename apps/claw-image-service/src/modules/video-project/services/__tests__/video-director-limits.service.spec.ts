import { VideoDirectorLimitsService } from '../video-director-limits.service';

const SETTINGS = { director: {}, projectsEnabled: true };

const serviceWith = (account: () => Promise<unknown>) =>
  new VideoDirectorLimitsService({ read: () => SETTINGS } as never, { account } as never);

describe('VideoDirectorLimitsService, whether this user gets a voice', () => {
  it('says no voice for a Free account and yes for a paid one', async () => {
    const free = serviceWith(async () => ({ isFreePlan: true }));
    const paid = serviceWith(async () => ({ isFreePlan: false }));
    expect((await free.read('u1')).voiceIncluded).toBe(false);
    expect((await paid.read('u1')).voiceIncluded).toBe(true);
  });

  it('leaves the voice asked for when no user is named or the account cannot be read', async () => {
    const down = serviceWith(async () => {
      throw new Error('down');
    });
    expect((await down.read('u1')).voiceIncluded).toBe(true);
    expect((await down.read()).voiceIncluded).toBe(true);
  });
});
