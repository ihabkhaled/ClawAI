import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { SETTINGS_METRIC_NAMES } from '../tunable-settings-metrics.constants';

const RULES = resolve(
  __dirname,
  '../../../../../../../infra/prometheus/rules/payment-settings.rules.yml',
);

// The alert rules only help while they name series the service really writes: a renamed metric would turn
// every rule into one that can never fire, with no error anywhere.
describe('settings registry alert rules', () => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed path to the repo's rule file
  const text = readFileSync(RULES, 'utf8');
  const referenced = [...new Set(text.match(/claw_payment_settings_[a-z_]+/gu))];

  it('read only series the exporter writes', () => {
    const written: readonly string[] = Object.values(SETTINGS_METRIC_NAMES);
    expect(referenced.length).toBeGreaterThan(0);
    for (const name of referenced) {
      expect(written, `${name} is not exported by payment-service`).toContain(name);
    }
  });

  it('cover invalid values, staleness, load failures, dangerous changes and replica drift', () => {
    expect(text).toContain(SETTINGS_METRIC_NAMES.invalidKeys);
    expect(text).toContain(SETTINGS_METRIC_NAMES.staleSeconds);
    expect(text).toContain(SETTINGS_METRIC_NAMES.loadFailures);
    expect(text).toContain(`${SETTINGS_METRIC_NAMES.changes}{danger="dangerous"}`);
    expect(text).toContain(SETTINGS_METRIC_NAMES.loadedInfo);
  });
});
