import { describe, expect, it } from 'vitest';

import * as codeLabels from '@/constants/code-label.constants';
import {
  RESEARCH_RUN_STATUS_KEYS,
  RESEARCH_RUN_WORKFLOW_KEYS,
} from '@/constants/research.constants';
import * as uiTextLabels from '@/constants/ui-text-label.constants';
import { ConnectorModelLifecycle } from '@/enums/connector-model-lifecycle.enum';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';

// Every key here reaches `t()` through a lookup table, which the literal-`t('...')` key guard cannot
// see. A key that does not resolve would print itself ("uiText.modelRole.coding") as a label.
function keysOf(map: Record<string, unknown>): string[] {
  return Object.values(map).flatMap((value) => {
    if (typeof value === 'string' && value.includes('.')) {
      return [value];
    }
    if (value instanceof Map) {
      return [...value.values()].filter((entry): entry is string => typeof entry === 'string');
    }
    if (typeof value === 'object' && value !== null) {
      return Object.values(value).filter((entry): entry is string => typeof entry === 'string');
    }
    return [];
  });
}

const ALL_KEYS = [
  ...new Set([
    ...keysOf(uiTextLabels),
    ...keysOf(codeLabels),
    ...RESEARCH_RUN_STATUS_KEYS.values(),
    ...RESEARCH_RUN_WORKFLOW_KEYS.values(),
  ]),
];

describe('status and role label keys', () => {
  it('finds the maps it is meant to check', () => {
    expect(ALL_KEYS).toContain('uiText.fileStatus.timedOut');
    expect(ALL_KEYS).toContain('uiText.qualityTier.S');
    expect(ALL_KEYS).toContain('codeLabels.messageDetails.confidence.High');
    expect(ALL_KEYS).toContain('research.runs.statuses.FAILED');
  });

  it.each(ALL_KEYS)('%s resolves in every locale', (key) => {
    for (const locale of Object.values(Locale)) {
      expect(getTranslation(locale, key), `${locale}:${key}`).not.toBe(key);
    }
  });

  it('labels every stage the connector API can send for a model', () => {
    for (const stage of Object.values(ConnectorModelLifecycle)) {
      expect(Object.hasOwn(uiTextLabels.MODEL_LIFECYCLE_LABEL_KEYS, stage), stage).toBe(true);
    }
  });

  it('writes no key out of a template literal', () => {
    for (const key of ALL_KEYS) {
      expect(key).not.toContain('${');
    }
  });
});
