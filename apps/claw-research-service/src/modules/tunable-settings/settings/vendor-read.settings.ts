import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/**
 * The admin numbers and switches of paid vendor reads of public content (ADR-309, rule 76). Money is in micro-USD
 * (1,000,000 = one US dollar). Every platform switch ships OFF and so does every provider row, so deploying this
 * changes nothing until an admin stores a vendor key and turns a platform on. A money cap at 0 turns that cap's
 * platform scope off; at a cap the step is skipped and the job goes on with free sources.
 */
const GROUP = 'Vendor reads';

function moneySetting(input: {
  key: string;
  default: number;
  max: number;
  description: string;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: 0,
    max: input.max,
    step: 1,
    unit: 'micro-USD',
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  });
}

function countSetting(input: {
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
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

function vendorSwitchSetting(input: {
  key: string;
  description: string;
}): ReturnType<typeof defineSetting<SettingType.Bool>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Bool,
    default: false,
    unit: '',
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  });
}

export const vendorReadSettingDefinitions = {
  vendorJobCapMicroUsd: moneySetting({
    key: 'research.vendorJobCapMicroUsd',
    default: 400_000,
    max: 5_000_000,
    description:
      'The most one Deep research job may spend on paid vendor reads (every platform, Facebook included), in micro-USD. At the cap the job stops asking vendors and goes on with free sources. 0 turns vendor reads off for every job.',
  }),
  vendorDayCapMicroUsd: moneySetting({
    key: 'research.vendorDayCapMicroUsd',
    default: 20_000_000,
    max: 500_000_000,
    description:
      'The most all jobs together may spend on paid vendor reads (every platform, Facebook included) in one UTC day, in micro-USD. At the cap vendor reads are skipped until the next day. 0 turns them off.',
  }),
  vendorFacebookJobCapMicroUsd: moneySetting({
    key: 'research.vendorFacebookJobCapMicroUsd',
    default: 150_000,
    max: 2_000_000,
    description:
      'The most one job may spend on Facebook vendor reads, in micro-USD. Facebook is the dearest platform, so it has its own cap on top of the job cap and still counts against it. 0 turns Facebook reads off.',
  }),
  vendorFacebookDayCapMicroUsd: moneySetting({
    key: 'research.vendorFacebookDayCapMicroUsd',
    default: 5_000_000,
    max: 100_000_000,
    description:
      'The most all jobs together may spend on Facebook vendor reads in one UTC day, in micro-USD. 0 turns Facebook reads off.',
  }),
  vendorTryMaxChargeMicroUsd: moneySetting({
    key: 'research.vendorTryMaxChargeMicroUsd',
    default: 20_000,
    max: 500_000,
    description:
      'The most one admin Try or Test of a paid vendor row may spend, in micro-USD. A run that could cost more is told this as its own cap (a flat-price row dearer than this is refused). It is counted in the same daily vendor spend as jobs, and the platform day cap still applies. 0 turns Try and Test of paid vendor rows off.',
  }),
  vendorTryMaxItems: countSetting({
    key: 'research.vendorTryMaxItems',
    default: 3,
    min: 1,
    max: 10,
    unit: 'results',
    description:
      'How many results one admin Try or Test of a paid vendor row asks for and shows. Kept small so a check costs as little as possible.',
  }),
  vendorResultsPerPlatform: countSetting({
    key: 'research.vendorResultsPerPlatform',
    default: 20,
    min: 1,
    max: 100,
    unit: 'results',
    description:
      'How many public posts one social search asks for from one platform. A row can ask for fewer. More results cost more per job.',
  }),
  vendorRunTimeoutSeconds: countSetting({
    key: 'research.vendorRunTimeoutSeconds',
    default: 120,
    min: 15,
    max: 600,
    unit: 'seconds',
    description:
      'How long one vendor run may take. A run still going after this is aborted and the step is skipped. The vendor is also told this as its own run limit.',
  }),
  vendorPollIntervalMs: countSetting({
    key: 'research.vendorPollIntervalMs',
    default: 2_000,
    min: 500,
    max: 10_000,
    unit: 'ms',
    description:
      'How often a running vendor run is asked whether it has finished. Longer means fewer calls, slower answers.',
  }),
  vendorCallTimeoutMs: countSetting({
    key: 'research.vendorCallTimeoutMs',
    default: 20_000,
    min: 2_000,
    max: 60_000,
    unit: 'ms',
    description:
      'How long one request to a vendor (start, check, read the results, stop) may take before it is given up on. The whole run is still limited by the run time above.',
  }),
  vendorSpendRedisTimeoutMs: countSetting({
    key: 'research.vendorSpendRedisTimeoutMs',
    default: 1_500,
    min: 200,
    max: 10_000,
    unit: 'ms',
    description:
      'How long the money counter may take to answer before a vendor read is skipped. The counter must answer for money to be counted, so a slow answer is a skip, never a free call.',
  }),
  vendorTextMaxChars: countSetting({
    key: 'research.vendorTextMaxChars',
    default: 20_000,
    min: 500,
    max: 200_000,
    unit: 'characters',
    description:
      'The longest text kept from one item a vendor returned (a transcript, a post, a page). Only excerpts are kept, never whole profiles.',
  }),
  vendorYoutubeEnabled: vendorSwitchSetting({
    key: 'research.vendorYoutubeEnabled',
    description:
      'Lets research ask a paid collecting service for public YouTube content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for YouTube with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorRedditEnabled: vendorSwitchSetting({
    key: 'research.vendorRedditEnabled',
    description:
      'Lets research ask a paid collecting service for public Reddit content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for Reddit with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorTiktokEnabled: vendorSwitchSetting({
    key: 'research.vendorTiktokEnabled',
    description:
      'Lets research ask a paid collecting service for public TikTok content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for TikTok with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorTelegramEnabled: vendorSwitchSetting({
    key: 'research.vendorTelegramEnabled',
    description:
      'Lets research ask a paid collecting service for public Telegram content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for Telegram with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorThreadsEnabled: vendorSwitchSetting({
    key: 'research.vendorThreadsEnabled',
    description:
      'Lets research ask a paid collecting service for public Threads content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for Threads with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorInstagramEnabled: vendorSwitchSetting({
    key: 'research.vendorInstagramEnabled',
    description:
      'Lets research ask a paid collecting service for public Instagram content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for Instagram with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorXEnabled: vendorSwitchSetting({
    key: 'research.vendorXEnabled',
    description:
      'Lets research ask a paid collecting service for public X content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for X with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorFacebookEnabled: vendorSwitchSetting({
    key: 'research.vendorFacebookEnabled',
    description:
      'Lets research ask a paid collecting service for public Facebook content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for Facebook with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorLinkedinEnabled: vendorSwitchSetting({
    key: 'research.vendorLinkedinEnabled',
    description:
      'Lets research ask a paid collecting service for public LinkedIn content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for LinkedIn with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorSubstackEnabled: vendorSwitchSetting({
    key: 'research.vendorSubstackEnabled',
    description:
      'Lets research ask a paid collecting service for public Substack content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for Substack with a stored key. Our own server is always asked first. Off by default.',
  }),
  vendorWebEnabled: vendorSwitchSetting({
    key: 'research.vendorWebEnabled',
    description:
      'Lets research ask a paid collecting service for public web page (page reader) content (search words or a public link only; never a login, cookie or private profile). Needs a provider row for web page (page reader) with a stored key. Our own server is always asked first. Off by default.',
  }),
};
