import { describe, expect, it } from 'vitest';

import { RegistrySettingType } from '@/enums/registry-setting.enum';
import type { RegistrySettingView } from '@/types/registry-settings.types';
import {
  registryGroupLabel,
  registrySettingText,
  registryUnitLabel,
} from '@/utilities/registry-settings-text.utility';

const known = {
  key: 'auth.refreshReuseGraceMs',
  type: RegistrySettingType.Int,
  unit: 'ms',
  description: 'The server English text.',
  group: 'Sessions',
} as RegistrySettingView;
const unknown = { ...known, key: 'auth.somethingNew', unit: 'bananas' } as RegistrySettingView;

describe('registry setting text lookup', () => {
  it('shows the translated title, unit and description in another locale', () => {
    const text = registrySettingText(known, 'fr');
    expect(text.hasTitle).toBe(true);
    expect(text.title).not.toBe(known.key);
    expect(text.description).not.toBe(known.description);
    expect(text.unit).toBe('ms');
    expect(registrySettingText(known, 'ar').unit).toBe('مللي ثانية');
  });

  it('keeps the server description in English but still gives a title', () => {
    const text = registrySettingText(known, 'en');
    expect(text.description).toBe(known.description);
    expect(text).toMatchObject({ hasTitle: true, title: 'Refresh token reuse grace' });
  });

  it('falls back to the raw key and the server text, never blank', () => {
    expect(registrySettingText(unknown, 'de')).toEqual({
      title: 'auth.somethingNew',
      hasTitle: false,
      description: known.description,
      unit: 'bananas',
    });
    expect(registrySettingText(known, 'xx').description).toBe(known.description);
  });

  it('translates groups and units, and leaves an unknown one as the server wrote it', () => {
    expect(registryGroupLabel('Sessions', 'it')).toBe('Sessioni');
    expect(registryGroupLabel('Nope', 'it')).toBe('Nope');
    expect(registryUnitLabel('seconds', 'de')).toBe('Sekunden');
    expect(registryUnitLabel('seconds', 'en')).toBe('seconds');
  });

  it('writes the days unit and the new group names for a hyphenated scope key', () => {
    expect(registryUnitLabel('days', 'ar')).toBe('أيام');
    expect(registryUnitLabel('days', 'ja')).toBe('日');
    expect(registryGroupLabel('Retention', 'de')).toBe('Aufbewahrung');
    const key = 'thread-generation.ownerMaxRunning';
    const text = registrySettingText(
      { ...known, key, unit: 'generations' } as RegistrySettingView,
      'fr',
    );
    expect(text.hasTitle).toBe(true);
    expect(text.title).toBe('Tâches de génération en cours par utilisateur');
    expect(text.unit).toBe('générations');
  });
});
