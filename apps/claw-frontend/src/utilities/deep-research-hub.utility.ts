import { ROUTES } from '@/constants/routes.constants';
import {
  DeepResearchAvailability,
  DeepResearchHubCheckId,
  DeepResearchHubCheckState,
  DeepResearchHubLinkId,
} from '@/enums/deep-research.enum';
import type {
  DeepResearchHubCheck,
  DeepResearchHubFacts,
  DeepResearchHubLink,
  DeepResearchHubLinkInput,
} from '@/types/deep-research-hub.types';
import type { TranslateFunction } from '@/types/i18n.types';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** The key of the label of each state of the main switch. */
export const DEEP_RESEARCH_STATE_KEYS: Readonly<Record<DeepResearchAvailability, string>> = {
  [DeepResearchAvailability.OFF]: 'deepResearchHub.state.off',
  [DeepResearchAvailability.ADMINS]: 'deepResearchHub.state.admins',
  [DeepResearchAvailability.EVERYONE]: 'deepResearchHub.state.everyone',
};

const stateOf = (done: boolean, unknown: boolean): DeepResearchHubCheckState => {
  if (unknown) {
    return DeepResearchHubCheckState.UNKNOWN;
  }
  return done ? DeepResearchHubCheckState.OK : DeepResearchHubCheckState.TODO;
};

const timeText = (iso: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

/** The launch checklist: keys stored, models set, the worker alive and the switch. Unknown while a fact is missing. */
export function readinessOf(
  facts: DeepResearchHubFacts,
  t: TranslateFunction,
  locale: string,
): DeepResearchHubCheck[] {
  const { keys, models, worker, availability } = facts;
  const workerCheck = ((): DeepResearchHubCheck => {
    if (worker === null) {
      return {
        id: DeepResearchHubCheckId.WORKER,
        state: DeepResearchHubCheckState.UNKNOWN,
        text: t('deepResearchHub.readiness.worker'),
      };
    }
    if (worker.alive) {
      return {
        id: DeepResearchHubCheckId.WORKER,
        state: DeepResearchHubCheckState.OK,
        text: t('deepResearchHub.readiness.worker'),
      };
    }
    return {
      id: DeepResearchHubCheckId.WORKER,
      state: DeepResearchHubCheckState.TODO,
      text:
        worker.seenAt === null
          ? t('deepResearchHub.readiness.workerNever')
          : t('deepResearchHub.readiness.workerDown', { time: timeText(worker.seenAt, locale) }),
    };
  })();
  return [
    {
      id: DeepResearchHubCheckId.KEYS,
      state: stateOf(keys !== null && keys.stored > 0, keys === null),
      text: t('deepResearchHub.readiness.keys', {
        stored: keys?.stored ?? 0,
        total: keys?.total ?? 0,
      }),
    },
    {
      id: DeepResearchHubCheckId.MODELS,
      state: stateOf(models !== null && models.set === models.total, models === null),
      text: t('deepResearchHub.readiness.models', {
        set: models?.set ?? 0,
        total: models?.total ?? 0,
      }),
    },
    workerCheck,
    {
      id: DeepResearchHubCheckId.SWITCH,
      state: stateOf(availability === DeepResearchAvailability.EVERYONE, availability === null),
      text: t('deepResearchHub.readiness.switch', {
        state: availability === null ? '…' : t(DEEP_RESEARCH_STATE_KEYS[availability]),
      }),
    },
  ];
}

/** True when every check is done. */
export const isReady = (checks: readonly DeepResearchHubCheck[]): boolean =>
  checks.every((check) => check.state === DeepResearchHubCheckState.OK);

/** The places that decide how Deep research behaves, each with its current state. */
export function hubLinksOf(input: DeepResearchHubLinkInput): DeepResearchHubLink[] {
  const { t, locale, priceMicroUsd, researchSettings, models, keys } = input;
  return [
    {
      id: DeepResearchHubLinkId.PRICE,
      href: ROUTES.ADMIN_SETTINGS_SCOPE('auth'),
      title: t('deepResearchHub.links.price'),
      value:
        priceMicroUsd === null
          ? null
          : t('deepResearchHub.links.priceValue', {
              price: formatEstimatedUsd(priceMicroUsd, locale),
            }),
    },
    {
      id: DeepResearchHubLinkId.RESEARCH_SETTINGS,
      href: ROUTES.ADMIN_SETTINGS_SCOPE('research'),
      title: t('deepResearchHub.links.researchSettings'),
      value:
        researchSettings === null
          ? null
          : t('deepResearchHub.links.researchSettingsValue', {
              count: researchSettings.count,
              changed: researchSettings.changed,
            }),
    },
    {
      id: DeepResearchHubLinkId.MODELS,
      href: ROUTES.ADMIN_SMART_ROUTER,
      title: t('deepResearchHub.links.models'),
      value:
        models === null
          ? null
          : t('deepResearchHub.links.modelsValue', { set: models.set, total: models.total }),
    },
    {
      id: DeepResearchHubLinkId.KEYS,
      href: ROUTES.RESEARCH_PROVIDERS,
      title: t('deepResearchHub.links.keys'),
      value:
        keys === null
          ? null
          : t('deepResearchHub.links.keysValue', { stored: keys.stored, total: keys.total }),
    },
    {
      id: DeepResearchHubLinkId.CATALOGUE,
      href: ROUTES.RESEARCH_PLATFORMS,
      title: t('deepResearchHub.links.catalogue'),
      value: t('deepResearchHub.links.catalogueValue'),
    },
    {
      id: DeepResearchHubLinkId.DASHBOARD,
      href: ROUTES.RESEARCH_DEEP_DASHBOARD,
      title: t('deepResearchHub.links.dashboard'),
      value: t('deepResearchHub.links.dashboardValue'),
    },
    {
      id: DeepResearchHubLinkId.PLANS,
      href: ROUTES.ADMIN_PLANS,
      title: t('deepResearchHub.links.plans'),
      value: t('deepResearchHub.links.plansValue'),
    },
  ];
}
