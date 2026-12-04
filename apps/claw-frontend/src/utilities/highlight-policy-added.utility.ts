// The two settings added after policy version 1 (ADR-242 batch). The server's schema is strict and
// an older live-service refuses a version that carries one, so nothing writes them on its own: a key
// is sent only when the administrator typed a value, and clearing it removes the key.

import type {
  HighlightAdminPolicyView,
  HighlightPolicyAddedNumberKey,
  HighlightPolicyAddedSettings,
  HighlightPolicyConfig,
} from '@claw/shared-types';

import { HIGHLIGHT_POLICY_ADDED_FIELDS } from '@/constants/highlight-admin.constants';
import type {
  HighlightPolicyBuild,
  HighlightPolicyDraft,
  HighlightPolicyProblem,
  HighlightPolicyRow,
} from '@/types/highlight-admin.types';
import {
  formatHighlightPolicyBound,
  formatHighlightPolicyValue,
  parseHighlightPolicyValue,
} from '@/utilities/highlight-admin.utility';

function storedAddedValue(
  config: HighlightPolicyConfig,
  key: HighlightPolicyAddedNumberKey,
): number | undefined {
  const settings: HighlightPolicyAddedSettings = config as HighlightPolicyAddedSettings;
  return settings[key];
}

/** Rows for the optional settings: the server's default as the placeholder, never as a value. */
export function highlightPolicyAddedRows(
  draft: HighlightPolicyDraft,
  defaults: HighlightAdminPolicyView['defaults'],
  problems: ReadonlyMap<string, HighlightPolicyProblem>,
): HighlightPolicyRow[] {
  return HIGHLIGHT_POLICY_ADDED_FIELDS.map((field) => {
    const typed = draft.texts[field.key];
    const stored = storedAddedValue(draft.config, field.key);
    const fallback = defaults?.[field.key];
    return {
      path: field.key,
      labelKey: field.labelKey,
      value: typed ?? (stored === undefined ? '' : formatHighlightPolicyValue(stored, field.kind)),
      placeholder:
        fallback === undefined ? undefined : formatHighlightPolicyValue(fallback, field.kind),
      isInvalid:
        typed !== undefined &&
        typed.trim() !== '' &&
        parseHighlightPolicyValue(typed, field.kind) === undefined,
      isOptional: false,
      problem: problems.get(field.key) ?? null,
    };
  });
}

/** Applies what was typed to a built config: a blank field removes the key. */
export function withHighlightAddedSettings(
  build: HighlightPolicyBuild,
  texts: Readonly<Record<string, string>>,
): HighlightPolicyBuild {
  const config: Record<string, unknown> = { ...build.config };
  const invalidPaths = [...build.invalidPaths];
  for (const field of HIGHLIGHT_POLICY_ADDED_FIELDS) {
    const typed = texts[field.key];
    if (typed === undefined) {
      continue;
    }
    if (typed.trim() === '') {
      delete config[field.key];
      continue;
    }
    const parsed = parseHighlightPolicyValue(typed, field.kind);
    if (parsed === undefined || parsed === null) {
      invalidPaths.push(field.key);
    } else {
      config[field.key] = parsed;
    }
  }
  return { config: config as HighlightPolicyConfig, invalidPaths };
}

/** The optional settings outside the server's ranges. An older server sends no ranges. */
export function highlightAddedProblems(
  config: HighlightPolicyConfig,
  bounds: HighlightAdminPolicyView['bounds'] | undefined,
): Map<string, HighlightPolicyProblem> {
  const found = new Map<string, HighlightPolicyProblem>();
  for (const field of HIGHLIGHT_POLICY_ADDED_FIELDS) {
    const value = storedAddedValue(config, field.key);
    const range = bounds?.added?.[field.key];
    if (value !== undefined && range !== undefined && (value < range.min || value > range.max)) {
      found.set(field.key, {
        messageKey: 'highlights.admin.outOfRange',
        params: {
          min: formatHighlightPolicyBound(range.min, field.kind, Math.ceil),
          max: formatHighlightPolicyBound(range.max, field.kind, Math.floor),
        },
      });
    }
  }
  return found;
}
