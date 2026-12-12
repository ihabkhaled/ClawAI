import type { CachedSettingsReader } from '@claw/shared-settings';

import { createLoadedSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { chatSettingsRegistry } from '../../settings/chat.settings';
import { readChatSetting } from '../chat-setting-reader.utility';

const { webSearchesPerAnswer } = chatSettingsRegistry.settings;

describe('readChatSetting', () => {
  it('serves the value the reader holds for the key', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      {
        key: webSearchesPerAnswer.key,
        value: '9',
        version: 2,
        updatedAt: new Date(0),
        updatedBy: null,
        defaultHash: null,
      },
    ]);
    expect(readChatSetting(reader, webSearchesPerAnswer)).toBe(9);
  });

  it('serves the default when no reader is wired', () => {
    expect(readChatSetting(undefined, webSearchesPerAnswer)).toBe(4);
  });

  it('serves the default, and does not throw, when the reader throws', () => {
    const broken = {
      get: () => {
        throw new Error('reader broken');
      },
    } as unknown as CachedSettingsReader;
    expect(readChatSetting(broken, webSearchesPerAnswer)).toBe(4);
  });

  it('serves the default, and does not throw, when the thrown value is not an Error', () => {
    const broken = {
      get: () => {
        throw 'not an error object';
      },
    } as unknown as CachedSettingsReader;
    expect(readChatSetting(broken, webSearchesPerAnswer)).toBe(4);
  });
});
