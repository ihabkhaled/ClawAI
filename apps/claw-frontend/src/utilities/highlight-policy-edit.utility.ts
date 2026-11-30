import { HIGHLIGHT_DENIED_PLATFORMS_PATH } from '@/constants/highlight-admin.constants';
import type {
  HighlightPolicyDraftChange,
  HighlightPolicyEditors,
} from '@/types/highlight-admin.types';
import { parseHighlightPlatformList } from '@/utilities/highlight-admin.utility';

/** The editor's setters, each one change of the draft. */
export function highlightPolicyEditors(
  change: (apply: HighlightPolicyDraftChange) => void,
): HighlightPolicyEditors {
  return {
    setText: (path, value) =>
      change((draft) => ({ ...draft, texts: { ...draft.texts, [path]: value } })),
    setSwitch: (key, value) =>
      change((draft) => ({ ...draft, config: { ...draft.config, [key]: value } })),
    setPlanEnabled: (slug, enabled) =>
      change((draft) => {
        const { config } = draft;
        if (slug === null) {
          return {
            ...draft,
            config: { ...config, defaultPlan: { ...config.defaultPlan, enabled } },
          };
        }
        const plan = config.plans[slug];
        return plan === undefined
          ? draft
          : {
              ...draft,
              config: { ...config, plans: { ...config.plans, [slug]: { ...plan, enabled } } },
            };
      }),
    // The typed text is kept as typed, so a trailing comma is not eaten while typing.
    setDeniedPlatforms: (value) =>
      change((draft) => ({
        texts: { ...draft.texts, [HIGHLIGHT_DENIED_PLATFORMS_PATH]: value },
        config: { ...draft.config, deniedPlatforms: parseHighlightPlatformList(value) },
      })),
    addPlan: (slug) =>
      change((draft) =>
        draft.config.plans[slug] === undefined
          ? {
              ...draft,
              config: {
                ...draft.config,
                plans: {
                  ...draft.config.plans,
                  [slug]: { ...draft.config.defaultPlan, enabled: true },
                },
              },
            }
          : draft,
      ),
    setChain: (chain, refs) =>
      change((draft) => ({
        ...draft,
        config: {
          ...draft.config,
          platformModelChains: { ...draft.config.platformModelChains, [chain]: refs },
        },
      })),
  };
}
