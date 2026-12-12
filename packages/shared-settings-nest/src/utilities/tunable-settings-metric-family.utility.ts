import { escapeMetricLabelValue } from '@claw/shared-utilities';

import type {
  TunableSettingsMetricKind,
  TunableSettingsMetricSample,
} from '../types/tunable-settings.types';

function renderLabels(labels: Record<string, string> | undefined): string {
  if (labels === undefined) {
    return '';
  }
  const pairs = Object.entries(labels).map(
    ([label, text]) => `${label}="${escapeMetricLabelValue(text)}"`,
  );
  return `{${pairs.join(',')}}`;
}

/** One Prometheus family: its `# HELP` and `# TYPE` lines, then one line per sample. */
export function renderMetricFamily(
  name: string,
  kind: TunableSettingsMetricKind,
  help: string,
  samples: readonly TunableSettingsMetricSample[],
): string[] {
  return [
    `# HELP ${name} ${help}`,
    `# TYPE ${name} ${kind}`,
    ...samples.map(({ labels, value }) => `${name}${renderLabels(labels)} ${String(value)}`),
  ];
}
