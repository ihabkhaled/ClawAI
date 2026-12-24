import { convertAudioSettings } from '@claw/shared-convert';
import { readFile } from 'node:fs/promises';

const FILE = new URL(
  '../../../../../claw-frontend/src/lib/i18n/locales/convert-audio-translations.ts',
  import.meta.url,
);

describe('audio settings text', () => {
  it('has a block for every audio setting', async () => {
    const text = await readFile(FILE, 'utf8');
    for (const definition of Object.values(convertAudioSettings.settings)) {
      expect(text).toContain(`'${definition.key}': {`);
    }
  });
});
