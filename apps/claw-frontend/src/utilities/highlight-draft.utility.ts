import { HIGHLIGHT_DRAFT_STORAGE_PREFIX } from '@/constants/highlight.constants';
import type { HighlightWizardForm } from '@/types/highlight.types';

/**
 * The wizard draft, kept per user in `sessionStorage` so an OAuth redirect or a reload keeps it.
 * The rights tick and the probe answer are never part of it. Storage may be missing or throw.
 */
export function saveHighlightDraft(userId: string, form: HighlightWizardForm): void {
  try {
    window.sessionStorage.setItem(
      `${HIGHLIGHT_DRAFT_STORAGE_PREFIX}${userId}`,
      JSON.stringify(form),
    );
  } catch {
    // Private mode or a full store: the draft is a convenience only.
  }
}

export function clearHighlightDraft(userId: string): void {
  try {
    window.sessionStorage.removeItem(`${HIGHLIGHT_DRAFT_STORAGE_PREFIX}${userId}`);
  } catch {
    // Nothing was kept.
  }
}

/** The stored draft over `fallback`, field by field; a field of the wrong type is dropped. */
export function loadHighlightDraft(
  userId: string,
  fallback: HighlightWizardForm,
): HighlightWizardForm {
  try {
    const raw = window.sessionStorage.getItem(`${HIGHLIGHT_DRAFT_STORAGE_PREFIX}${userId}`);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return fallback;
    }
    const stored = parsed as Record<string, unknown>;
    const keep = Object.entries(fallback).map(([key, value]) => {
      const candidate = stored[key];
      const sameShape =
        typeof candidate === typeof value &&
        Array.isArray(candidate) === Array.isArray(value) &&
        candidate !== null;
      return [key, sameShape ? candidate : value];
    });
    const merged = Object.fromEntries(keep) as HighlightWizardForm;
    return { ...merged, publish: { ...fallback.publish, ...merged.publish } };
  } catch {
    return fallback;
  }
}
