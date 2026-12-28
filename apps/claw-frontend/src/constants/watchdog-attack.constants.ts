import type { VariantProps } from 'class-variance-authority';

import type { badgeVariants } from '@/components/ui/badge';
import { WatchdogAttackOutcome } from '@/enums/watchdog-attack-outcome.enum';
import { WatchdogAttackResult } from '@/enums/watchdog-attack-result.enum';
import { WatchdogMatchPart } from '@/enums/watchdog-match-part.enum';
import { WatchdogOutcomeGroup } from '@/enums/watchdog-outcome-group.enum';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

export const WATCHDOG_OUTCOME_LABEL_KEYS: Readonly<Record<WatchdogAttackOutcome, string>> = {
  [WatchdogAttackOutcome.REFUSED_AT_EDGE]: 'adminWatchdog.attack.outcome.refusedAtEdge',
  [WatchdogAttackOutcome.RATE_LIMITED]: 'adminWatchdog.attack.outcome.rateLimited',
  [WatchdogAttackOutcome.REFUSED]: 'adminWatchdog.attack.outcome.refused',
  [WatchdogAttackOutcome.NOT_FOUND]: 'adminWatchdog.attack.outcome.notFound',
  [WatchdogAttackOutcome.REDIRECTED]: 'adminWatchdog.attack.outcome.redirected',
  [WatchdogAttackOutcome.SERVED]: 'adminWatchdog.attack.outcome.served',
  [WatchdogAttackOutcome.SERVER_ERROR]: 'adminWatchdog.attack.outcome.serverError',
  [WatchdogAttackOutcome.UNKNOWN]: 'adminWatchdog.attack.outcome.unknown',
};

export const WATCHDOG_OUTCOME_MEANING_KEYS: Readonly<Record<WatchdogAttackOutcome, string>> = {
  [WatchdogAttackOutcome.REFUSED_AT_EDGE]: 'adminWatchdog.attack.meaning.refusedAtEdge',
  [WatchdogAttackOutcome.RATE_LIMITED]: 'adminWatchdog.attack.meaning.rateLimited',
  [WatchdogAttackOutcome.REFUSED]: 'adminWatchdog.attack.meaning.refused',
  [WatchdogAttackOutcome.NOT_FOUND]: 'adminWatchdog.attack.meaning.notFound',
  [WatchdogAttackOutcome.REDIRECTED]: 'adminWatchdog.attack.meaning.redirected',
  [WatchdogAttackOutcome.SERVED]: 'adminWatchdog.attack.meaning.served',
  [WatchdogAttackOutcome.SERVER_ERROR]: 'adminWatchdog.attack.meaning.serverError',
  [WatchdogAttackOutcome.UNKNOWN]: 'adminWatchdog.attack.meaning.unknown',
};

/** What the evidence allows us to say, in the words the badge shows. */
export const WATCHDOG_RESULT_LABEL_KEYS: Readonly<Record<WatchdogAttackResult, string>> = {
  [WatchdogAttackResult.SUCCEEDED]: 'adminWatchdog.attack.result.succeeded',
  [WatchdogAttackResult.FAILED]: 'adminWatchdog.attack.result.failed',
  [WatchdogAttackResult.CANNOT_PROVE]: 'adminWatchdog.attack.result.cannotProve',
};

/** Why the badge says what it says: the same three words, spelled out in the tooltip. */
export const WATCHDOG_RESULT_REASON_KEYS: Readonly<Record<WatchdogAttackResult, string>> = {
  [WatchdogAttackResult.SUCCEEDED]: 'adminWatchdog.attack.resultReason.succeeded',
  [WatchdogAttackResult.FAILED]: 'adminWatchdog.attack.resultReason.failed',
  [WatchdogAttackResult.CANNOT_PROVE]: 'adminWatchdog.attack.resultReason.cannotProve',
};

/** Something got through is red; refused is muted; never green, because it cannot be proven safe. */
export const WATCHDOG_RESULT_VARIANTS: Readonly<Record<WatchdogAttackResult, BadgeVariant>> = {
  [WatchdogAttackResult.SUCCEEDED]: 'destructive',
  [WatchdogAttackResult.FAILED]: 'secondary',
  [WatchdogAttackResult.CANNOT_PROVE]: 'warning',
};

/** The outcomes behind each overview number. Every outcome is in exactly one group, so none is hidden. */
export const WATCHDOG_OUTCOME_GROUPS: Readonly<
  Record<WatchdogOutcomeGroup, readonly WatchdogAttackOutcome[]>
> = {
  [WatchdogOutcomeGroup.REFUSED]: [
    WatchdogAttackOutcome.REFUSED_AT_EDGE,
    WatchdogAttackOutcome.RATE_LIMITED,
    WatchdogAttackOutcome.REFUSED,
    WatchdogAttackOutcome.NOT_FOUND,
    WatchdogAttackOutcome.REDIRECTED,
  ],
  [WatchdogOutcomeGroup.SERVED]: [WatchdogAttackOutcome.SERVED],
  [WatchdogOutcomeGroup.REVIEW]: [
    WatchdogAttackOutcome.SERVER_ERROR,
    WatchdogAttackOutcome.UNKNOWN,
  ],
};

export const WATCHDOG_OUTCOME_GROUP_LABEL_KEYS: Readonly<Record<WatchdogOutcomeGroup, string>> = {
  [WatchdogOutcomeGroup.REFUSED]: 'adminWatchdog.attack.overview.refused',
  [WatchdogOutcomeGroup.SERVED]: 'adminWatchdog.attack.overview.served',
  [WatchdogOutcomeGroup.REVIEW]: 'adminWatchdog.attack.overview.review',
};

export const WATCHDOG_MATCH_PART_LABEL_KEYS: Readonly<Record<WatchdogMatchPart, string>> = {
  [WatchdogMatchPart.PATH]: 'adminWatchdog.attack.part.path',
  [WatchdogMatchPart.QUERY]: 'adminWatchdog.attack.part.query',
  [WatchdogMatchPart.REFERER]: 'adminWatchdog.attack.part.referer',
  [WatchdogMatchPart.USER_AGENT]: 'adminWatchdog.attack.part.userAgent',
};

/** A kind in this list means the attack got through: content, an account or a secret. */
export const WATCHDOG_SUCCESS_KINDS: readonly string[] = [
  'attack-served',
  'success-after-attack',
  'probe-succeeded',
  'credential-attack-succeeded',
  'auth-failure-burst-then-success',
  'account-sign-in-after-failures',
  'secret-leaked',
  'egress-after-attack',
  'internal-path-leak',
];

/** No response content came back, so this attempt failed. */
export const WATCHDOG_NO_CONTENT_OUTCOMES: readonly string[] = [
  'refused-at-edge',
  'rate-limited',
  'refused',
  'not-found',
  'redirected',
];

/** Only an IP-shaped source goes into a shell command, so nothing can break out of the quotes. */
export const WATCHDOG_SOURCE_ADDRESS_PATTERN = /^[0-9A-Fa-f:.]{3,45}$/;

export const WATCHDOG_BAN_STATUS_COMMAND = 'sudo fail2ban-client status claw-nginx-scan';

/** The anchor of the glossary on the watchdog dashboard; every help link points at it. */
export const WATCHDOG_GLOSSARY_ID = 'watchdog-glossary';
