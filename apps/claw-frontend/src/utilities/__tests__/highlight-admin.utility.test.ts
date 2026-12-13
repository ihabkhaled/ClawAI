import type { HighlightPlanPolicy, HighlightPolicyConfig } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_POLICY_SWITCH_DEFAULTS } from '@/constants/highlight-admin.constants';
import {
  HighlightPolicyChain,
  HighlightPolicyFieldKind,
  HighlightPolicySwitch,
} from '@/enums/highlight.enum';
import type { HighlightPolicyDraft } from '@/types/highlight-admin.types';
import {
  buildHighlightPolicyConfig,
  formatHighlightPolicyValue,
  highlightPolicyPlanSections,
  parseHighlightPolicyValue,
} from '@/utilities/highlight-admin.utility';
import { highlightPolicyEditors } from '@/utilities/highlight-policy-edit.utility';

const plan: HighlightPlanPolicy = {
  enabled: true,
  jobsPerMonth: 1,
  jobsPerDay: 1,
  concurrentJobs: 1,
  maxSourceSeconds: 900,
  maxClips: 3,
  maxOutputHeight: 720,
  priceMicroUsdPerSourceMinute: 12_000,
  priceMicroUsdPerRendition: 30_000,
  // Deliberately not a whole number of MiB: an untouched field must keep it exactly.
  maxStoredBytes: 1_000_001,
};

const config = {
  featureEnabled: false,
  killSwitch: false,
  uploadsEnabled: false,
  deniedPlatforms: [],
  plans: { free: plan },
  defaultPlan: { ...plan, enabled: false },
  maxClipMs: 180_000,
  maxSourceBytes: 8_589_934_592,
  platformModelChains: { vision: [], text: [] },
} as unknown as HighlightPolicyConfig;

const draft: HighlightPolicyDraft = { config, texts: {} };

describe('highlight policy editor values', () => {
  it('moves money between dollars and micro-USD without floating point', () => {
    expect(formatHighlightPolicyValue(12_000, HighlightPolicyFieldKind.MONEY)).toBe('0.012');
    expect(parseHighlightPolicyValue('0.07', HighlightPolicyFieldKind.MONEY)).toBe(70_000);
    expect(parseHighlightPolicyValue('-1', HighlightPolicyFieldKind.MONEY)).toBeUndefined();
    expect(parseHighlightPolicyValue('abc', HighlightPolicyFieldKind.MONEY)).toBeUndefined();
  });

  it('reads whole numbers, MiB and a blank limit', () => {
    expect(parseHighlightPolicyValue('8192', HighlightPolicyFieldKind.MEBIBYTES)).toBe(
      8_589_934_592,
    );
    expect(parseHighlightPolicyValue('', HighlightPolicyFieldKind.OPTIONAL_INTEGER)).toBeNull();
    expect(parseHighlightPolicyValue('', HighlightPolicyFieldKind.INTEGER)).toBeUndefined();
    expect(parseHighlightPolicyValue('1.5', HighlightPolicyFieldKind.INTEGER)).toBeUndefined();
  });

  it('keeps every untouched value exactly and replaces only what was typed', () => {
    const built = buildHighlightPolicyConfig({
      config,
      texts: { 'plans.free.priceMicroUsdPerRendition': '0.05', maxClipMs: '90000' },
    });
    expect(built.invalidPaths).toEqual([]);
    expect(built.config.plans['free']?.priceMicroUsdPerRendition).toBe(50_000);
    expect(built.config.plans['free']?.maxStoredBytes).toBe(1_000_001);
    expect(built.config.maxClipMs).toBe(90_000);
    expect(built.config.defaultPlan).toEqual(config.defaultPlan);
  });

  it('reports an unusable value instead of saving it', () => {
    const built = buildHighlightPolicyConfig({
      config,
      texts: { 'defaultPlan.maxClips': 'many', maxClipMs: '' },
    });
    expect(built.invalidPaths.toSorted()).toEqual(['defaultPlan.maxClips', 'maxClipMs']);
  });

  it('lists every plan and then the default plan', () => {
    expect(highlightPolicyPlanSections(draft).map((section) => section.slug)).toEqual([
      'free',
      null,
    ]);
  });

  it('writes a speech chain only when it has a model, and an emptied one disappears', () => {
    let current = draft;
    const editors = highlightPolicyEditors((apply) => {
      current = apply(current);
    });
    const ears = { connector: 'GEMINI', model: 'gemini-ears', style: 'OPENAI_COMPAT' } as never;

    const untouched = buildHighlightPolicyConfig(current).config.platformModelChains;
    expect('speech' in untouched).toBe(false);
    expect('speechClip' in untouched).toBe(false);

    editors.setChain(HighlightPolicyChain.SPEECH, [ears]);
    expect(buildHighlightPolicyConfig(current).config.platformModelChains).toMatchObject({
      speech: [{ connector: 'GEMINI', model: 'gemini-ears' }],
    });

    editors.setChain(HighlightPolicyChain.SPEECH, []);
    expect('speech' in buildHighlightPolicyConfig(current).config.platformModelChains).toBe(false);
    expect('speech' in current.config.platformModelChains).toBe(false);
  });

  it('keeps an emptied vision chain as an empty list, as before', () => {
    let current = draft;
    highlightPolicyEditors((apply) => {
      current = apply(current);
    }).setChain(HighlightPolicyChain.VISION, []);
    expect(current.config.platformModelChains.vision).toEqual([]);
  });

  it('writes the word timing switch only when the admin sets it', () => {
    let current = draft;
    const editors = highlightPolicyEditors((apply) => {
      current = apply(current);
    });

    expect('wordTimingEnabled' in buildHighlightPolicyConfig(current).config).toBe(false);

    editors.setSwitch(HighlightPolicySwitch.WORD_TIMING, false);

    expect(buildHighlightPolicyConfig(current).config).toMatchObject({ wordTimingEnabled: false });
  });

  it('writes the youtube.download switch only when the admin sets it, as true or false', () => {
    let current = draft;
    const editors = highlightPolicyEditors((apply) => {
      current = apply(current);
    });

    expect('youtubeDownloadScopeEnabled' in buildHighlightPolicyConfig(current).config).toBe(false);

    editors.setSwitch(HighlightPolicySwitch.YOUTUBE_DOWNLOAD_SCOPE, true);
    expect(buildHighlightPolicyConfig(current).config).toMatchObject({
      youtubeDownloadScopeEnabled: true,
    });

    editors.setSwitch(HighlightPolicySwitch.YOUTUBE_DOWNLOAD_SCOPE, false);
    expect(buildHighlightPolicyConfig(current).config).toMatchObject({
      youtubeDownloadScopeEnabled: false,
    });
  });

  it('writes the YouTube video download switch only when the admin sets it; it reads as on until then', () => {
    let current = draft;
    const editors = highlightPolicyEditors((apply) => {
      current = apply(current);
    });

    expect('youtubeDownloadEnabled' in buildHighlightPolicyConfig(current).config).toBe(false);
    expect(HIGHLIGHT_POLICY_SWITCH_DEFAULTS[HighlightPolicySwitch.YOUTUBE_DOWNLOAD]).toBe(true);

    editors.setSwitch(HighlightPolicySwitch.YOUTUBE_DOWNLOAD, false);
    expect(buildHighlightPolicyConfig(current).config).toMatchObject({
      youtubeDownloadEnabled: false,
    });
  });

  it('edits switches, a plan, the blocked platforms and a chain', () => {
    let current = draft;
    const editors = highlightPolicyEditors((apply) => {
      current = apply(current);
    });
    editors.setSwitch(HighlightPolicySwitch.FEATURE_ENABLED, true);
    editors.setPlanEnabled('free', false);
    editors.setDeniedPlatforms('twitch, kick,');
    editors.setChain(HighlightPolicyChain.TEXT, []);
    expect(current.config.featureEnabled).toBe(true);
    expect(current.config.plans['free']?.enabled).toBe(false);
    expect(current.config.deniedPlatforms).toEqual(['twitch', 'kick']);
    expect(current.texts['deniedPlatforms']).toBe('twitch, kick,');
  });
});
