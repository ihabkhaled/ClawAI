import { MEDIA_RESULT_HINT_PLAN } from '../media-tools.constants';

describe('MEDIA_RESULT_HINT_PLAN', () => {
  it('never suggests that bought credit unlocks filmed video, or that no media can be made', () => {
    expect(MEDIA_RESULT_HINT_PLAN).toContain(
      'Filmed video needs a paid plan, even with bought credit',
    );
    expect(MEDIA_RESULT_HINT_PLAN).toContain('other media may still work');
    expect(MEDIA_RESULT_HINT_PLAN).not.toContain('does not include media generation');
  });
});
