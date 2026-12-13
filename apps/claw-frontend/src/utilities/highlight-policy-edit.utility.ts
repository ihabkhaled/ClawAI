import type { HighlightPlatformModelChains } from '@claw/shared-types';

import { HIGHLIGHT_DENIED_PLATFORMS_PATH } from '@/constants/highlight-admin.constants';
import { HighlightPolicyChain } from '@/enums/highlight.enum';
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
      change((draft) => {
        const others = Object.fromEntries(
          Object.entries(draft.config.platformModelChains).filter(([key]) => key !== chain),
        );
        // The speech chains are optional: with no entry one is absent, not empty (the server refuses
        // an empty chain, and an older server refuses the key at all). The others keep their list.
        const isOptional =
          chain === HighlightPolicyChain.SPEECH || chain === HighlightPolicyChain.SPEECH_CLIP;
        return {
          ...draft,
          config: {
            ...draft.config,
            platformModelChains:
              isOptional && refs.length === 0
                ? (others as HighlightPlatformModelChains)
                : ({ ...others, [chain]: refs } as HighlightPlatformModelChains),
          },
        };
      }),
  };
}
