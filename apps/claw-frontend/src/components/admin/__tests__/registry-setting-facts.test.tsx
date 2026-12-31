import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RegistrySettingFacts } from '@/components/admin/registry-settings/registry-setting-facts';
import type { RegistrySettingView } from '@/types/registry-settings.types';

vi.mock('@/hooks/admin/use-registry-setting-text', () => ({
  useRegistrySettingText: (setting: { unit: string }) => ({ unit: setting.unit }),
}));

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ locale: 'en' }) }));

const t = (key: string): string => (key.endsWith('.on') ? 'On' : key);

function facts(value: unknown, unit: string): string {
  const setting = { value, unit, default: value, min: null, max: null, version: 1 };
  render(<RegistrySettingFacts setting={setting as unknown as RegistrySettingView} t={t} />);
  return screen.getByTestId('registry-setting-value').textContent ?? '';
}

describe('RegistrySettingFacts', () => {
  it('does not add "on/off" after a switch', () => {
    expect(facts(true, 'on/off')).not.toContain('on/off');
  });

  it('keeps the unit of a number', () => {
    expect(facts(30, 'seconds')).toContain('30 seconds');
  });

  it('agrees with the number and gives a model id no unit', () => {
    expect(facts(1, 'jobs')).toBe('1 job');
  });

  it('writes a model id without its unit', () => {
    expect(facts('gemini-decision-2', 'model')).toBe('gemini-decision-2');
  });

  it('says a hidden value is hidden instead of showing it', () => {
    const setting = { value: '', redacted: true, unit: 'basis points', default: 0, min: 0 };
    render(<RegistrySettingFacts setting={setting as unknown as RegistrySettingView} t={t} />);
    expect(screen.getByTestId('registry-setting-value').textContent).toBe(
      'registrySettings.fact.hidden',
    );
  });
});
