import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research free sources';

function freeSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    step: 1,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

function switchSetting(input: {
  key: string;
  description: string;
}): ReturnType<typeof defineSetting<SettingType.Bool>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Bool,
    default: true,
    unit: '',
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  });
}

/**
 * The free public discovery sources of a Deep research job (plan 0.3 item 9, rule 76): GDELT news search, Marginalia
 * small-web search, the Common Crawl index and the Wayback CDX index. They run beside the search engine rows, for jobs
 * only, cost nothing and never stop a job. The minimum gaps between calls follow each service's published rate limit.
 */
export const deepFreeSettings = {
  gdeltEnabled: switchSetting({
    key: 'research.deepFree.gdeltEnabled',
    description:
      'When on, Deep research jobs also search GDELT, a free public news index in many languages. A failure or a rate limit only skips GDELT for that slice.',
  }),
  marginaliaEnabled: switchSetting({
    key: 'research.deepFree.marginaliaEnabled',
    description:
      'When on and a Marginalia API key is set on the server, Deep research jobs also search Marginalia, a small-web index of personal sites and blogs. Without a key it is skipped quietly.',
  }),
  commonCrawlEnabled: switchSetting({
    key: 'research.deepFree.commonCrawlEnabled',
    description:
      'When on, Deep research jobs also look in the free Common Crawl index for more pages on the best sites found so far. A failure only skips it for that slice.',
  }),
  waybackEnabled: switchSetting({
    key: 'research.deepFree.waybackEnabled',
    description:
      'When on, Deep research jobs also look in the Internet Archive index for archived pages on the best sites found so far. A failure only skips it for that slice.',
  }),
  gdeltMinIntervalMs: freeSetting({
    key: 'research.deepFree.gdeltMinIntervalMs',
    default: 5_500,
    min: 5_000,
    max: 120_000,
    unit: 'ms',
    description:
      'Shortest wait between two calls to GDELT. GDELT asks for at most one request every 5 seconds, so the minimum is 5000.',
  }),
  marginaliaMinIntervalMs: freeSetting({
    key: 'research.deepFree.marginaliaMinIntervalMs',
    default: 2_000,
    min: 500,
    max: 120_000,
    unit: 'ms',
    description:
      'Shortest wait between two calls to Marginalia. Raise it if Marginalia answers too many requests.',
  }),
  commonCrawlMinIntervalMs: freeSetting({
    key: 'research.deepFree.commonCrawlMinIntervalMs',
    default: 3_000,
    min: 1_000,
    max: 120_000,
    unit: 'ms',
    description:
      'Shortest wait between two calls to the Common Crawl index. It is a free community service, so a gentle gap protects our access.',
  }),
  waybackMinIntervalMs: freeSetting({
    key: 'research.deepFree.waybackMinIntervalMs',
    default: 4_000,
    min: 1_000,
    max: 120_000,
    unit: 'ms',
    description:
      'Shortest wait between two calls to the Internet Archive index. The Archive limits heavy automated use, so a gentle gap protects our access.',
  }),
  queriesPerSlice: freeSetting({
    key: 'research.deepFree.queriesPerSlice',
    default: 1,
    min: 1,
    max: 5,
    unit: 'queries',
    description:
      'How many queries of each slice every free source is asked. More finds more but makes the slice slower.',
  }),
  resultsPerCall: freeSetting({
    key: 'research.deepFree.resultsPerCall',
    default: 15,
    min: 5,
    max: 50,
    unit: 'results',
    description:
      'Results asked from a free source in one call. They join the job links and are ranked and limited like all others.',
  }),
  seedHosts: freeSetting({
    key: 'research.deepFree.seedHosts',
    default: 2,
    min: 1,
    max: 5,
    unit: 'sites',
    description:
      'How many of the best sites found so far the Common Crawl and Internet Archive indexes are asked about in one slice.',
  }),
  maxReplyBytes: freeSetting({
    key: 'research.deepFree.maxReplyBytes',
    default: 1_000_000,
    min: 50_000,
    max: 5_000_000,
    unit: 'bytes',
    description:
      'Largest reply accepted from a free source. A bigger reply is refused and read no further.',
  }),
  callTimeoutMs: freeSetting({
    key: 'research.deepFree.callTimeoutMs',
    default: 10_000,
    min: 2_000,
    max: 60_000,
    unit: 'ms',
    description:
      'How long one call to a free source may take before it is given up. A slow source costs only its own slice time.',
  }),
  gdeltLookbackDays: freeSetting({
    key: 'research.deepFree.gdeltLookbackDays',
    default: 30,
    min: 1,
    max: 90,
    unit: 'days',
    description:
      'How many days back the GDELT news search looks. GDELT keeps about three months, so 90 is the limit.',
  }),
};
