import { act, renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it } from 'vitest';

import { SecuritySettingKey } from '@/enums/security-setting-key.enum';
import { useSecuritySettingsForm } from '@/hooks/admin/use-security-settings-form';
import type { SystemSettingView } from '@/types/admin-security-settings.types';

const KEY = SecuritySettingKey.TURNSTILE_SITE_KEY;
const stored = (value: string): SystemSettingView[] => [
  { key: KEY, value, updatedAt: '2026-12-17T00:00:00Z' },
];

/** Every value the page really painted, in order, with whether the server data was there. */
function renderForm(): {
  painted: Array<{ loaded: boolean; value: string | undefined }>;
  form: ReturnType<
    typeof renderHook<
      ReturnType<typeof useSecuritySettingsForm>,
      { settings: SystemSettingView[] | undefined }
    >
  >;
} {
  const painted: Array<{ loaded: boolean; value: string | undefined }> = [];
  const form = renderHook(
    ({ settings }: { settings: SystemSettingView[] | undefined }) => {
      const current = useSecuritySettingsForm(settings);
      useLayoutEffect(() => {
        painted.push({ loaded: settings !== undefined, value: current.values[KEY] });
      });
      return current;
    },
    { initialProps: { settings: undefined as SystemSettingView[] | undefined } },
  );
  return { painted, form };
}

describe('useSecuritySettingsForm', () => {
  it('never paints an empty field once the stored settings are there', () => {
    const { painted, form } = renderForm();
    form.rerender({ settings: stored('site-one') });
    expect(painted.filter((entry) => entry.loaded).map((entry) => entry.value)).toEqual([
      'site-one',
    ]);
  });

  it('starts again from the server data after a refetch, and keeps typing between refetches', () => {
    const { form } = renderForm();
    const first = stored('site-one');
    form.rerender({ settings: first });
    act(() => form.result.current.setValue(KEY, 'typed'));
    form.rerender({ settings: first });
    expect(form.result.current.values[KEY]).toBe('typed');
    form.rerender({ settings: stored('site-two') });
    expect(form.result.current.values[KEY]).toBe('site-two');
    expect(form.result.current.errors).toEqual({});
  });
});
