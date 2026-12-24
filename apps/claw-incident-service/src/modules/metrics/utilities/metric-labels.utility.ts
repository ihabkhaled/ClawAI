import {
  METRIC_LABEL_FALLBACK,
  METRIC_LABEL_VALUE_PATTERN,
} from '../constants/metric-label.constants';

/** `{a="x",b="y"}` with sorted names, or an empty text for no labels. */
export function renderMetricLabels(labels: Readonly<Record<string, string>>): string {
  const pairs = Object.entries(labels)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(
      ([name, value]) =>
        `${name}="${METRIC_LABEL_VALUE_PATTERN.test(value) ? value : METRIC_LABEL_FALLBACK}"`,
    );
  return pairs.length === 0 ? '' : `{${pairs.join(',')}}`;
}
