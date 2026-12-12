import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number research-service owns (rule 76, ADR-295, ADR-300). A default here is the value the
 * code used before the key became a setting, so the first deploy changes nothing. Bounds come from the real limit
 * of each number, not from the default plus a margin.
 *
 * `crawlDefaultMaxPages` is the size of a site crawl when the caller named none. A caller-chosen size and the
 * runtime-crawl admin cap are separate numbers and stay below the hard ceiling `CRAWL_MAX_PAGES_CEILING`
 * (200, an invariant), which this key can never exceed: its own maximum is half of it.
 *
 * `sourceRetentionDays` is RAISE-ONLY. Lowering retention deletes stored sources and claims sooner, and a
 * deletion cannot be undone, so the minimum is the default: an admin can keep evidence longer, never shorter,
 * and a rollback, a reset or a missing or out-of-range stored value all land on the default, which deletes
 * exactly what the code always deleted. The maximum is 90 days: the rows carry the user id and the question
 * text, and keeping personal data longer than a quarter needs a privacy decision, not an admin edit.
 */
export const researchSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  crawlDefaultMaxPages: defineSetting({
    key: 'research.crawlDefaultMaxPages',
    type: SettingType.Int,
    default: 20,
    min: 1,
    max: 100,
    step: 1,
    unit: 'pages',
    description:
      "How many pages one site crawl reads, the start page included, when the request did not name a size. Each page is a request to someone else's server and one billed page read, so a bigger default makes every such crawl slower and dearer. A request that names its own size, and the runtime crawl, ignore it. The hard ceiling of 200 pages stays fixed in code. 20 is what the service always used.",
    group: 'Crawl',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  sourceRetentionDays: defineSetting({
    key: 'research.sourceRetentionDays',
    type: SettingType.Int,
    default: 30,
    min: 30,
    max: 90,
    step: 1,
    unit: 'days',
    description:
      "How many days the stored evidence of a research run (pages read, snippets and the claims checked against them) is kept before the hourly cleanup deletes it for good. It can only be raised: 30 is the shortest, because lowering it would delete evidence sooner and a deletion cannot be undone. Longer keeps users' research data longer (it is tied to their account until they delete it). Applies at the next cleanup. 30 is what the service always used.",
    group: 'Retention',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
});
