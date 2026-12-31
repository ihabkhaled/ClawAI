import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING } from '../../../files/constants/chunked-upload.constants';
import { fileSettingsRegistry } from '../file.settings';

describe('file settings registry', () => {
  const { settings } = fileSettingsRegistry;

  // The behaviour must not change on deploy: the default is the number the code used before.
  it('defaults the open-session cap to the old CHUNKED_UPLOAD_MAX_OPEN_SESSIONS_PER_USER = 10', () => {
    expect(settings.chunkedUploadMaxOpenSessionsPerUser.default).toBe(10);
    expect(CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING).toBe(10);
  });

  it('pins the open-session cap: 2 - 10 in steps of 1, the maximum equals the default (tighten only)', () => {
    const cap = settings.chunkedUploadMaxOpenSessionsPerUser;
    expect([cap.min, cap.max, cap.step]).toEqual([2, 10, 1]);
    expect(cap.max).toBe(cap.default);
    expect(cap.unit).toBe('count');
    expect(cap.group).toBe('Anti-abuse');
    expect(cap.danger).toBe(SettingDanger.Caution);
    expect(cap.failMode).toBe(SettingFailMode.Default);
    expect(cap.appliesAt).toBe(SettingAppliesAt.Live);
  });

  it('seeds the speech-to-text order as Gemini, Groq, OpenAI and allows only the six orders', () => {
    const order = settings.sttProviderOrder;
    expect(order.default).toBe('gemini-groq-openai');
    expect(order.options).toHaveLength(6);
    expect(validateValue(order, 'openai-groq-gemini').ok).toBe(true);
    expect(validateValue(order, 'gemini-groq').ok).toBe(false);
  });

  it('seeds the faint-audio level at -35 dB, bounded on both sides', () => {
    const level = settings.sttFaintAudioPeakDb;
    expect(level.default).toBe(-35);
    expect(validateValue(level, -60).ok).toBe(true);
    expect(validateValue(level, -25).ok).toBe(true);
    expect(validateValue(level, -61).ok).toBe(false);
    expect(validateValue(level, -24).ok).toBe(false);
  });

  it('seeds the silence level at the old -50 dB, bounded on both sides', () => {
    const level = settings.sttSilencePeakDb;
    expect(level.key).toBe('file.stt.silencePeakDb');
    expect(level.default).toBe(-50);
    expect(validateValue(level, -91).ok).toBe(true);
    expect(validateValue(level, -40).ok).toBe(true);
    expect(validateValue(level, -92).ok).toBe(false);
    expect(validateValue(level, -39).ok).toBe(false);
    expect(validateValue(level, -50.5).ok).toBe(false);
  });

  it('keeps every key under the file scope with a unit, description and group', () => {
    expect(fileSettingsRegistry.definitions).toHaveLength(71);
    for (const definition of fileSettingsRegistry.definitions) {
      expect(definition.key.startsWith('file.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  it.each([
    ['one session (a composer could not attach two files)', 1],
    ['zero', 0],
    ['above the old constant, which would loosen the unscanned-bytes bound', 11],
    ['a negative number', -1],
    ['a fraction', 2.5],
  ])('refuses %s and never clamps it', (_label, value) => {
    expect(validateValue(settings.chunkedUploadMaxOpenSessionsPerUser, value).ok).toBe(false);
  });

  it.each([2, 5, 10])('accepts %i', (value) => {
    expect(validateValue(settings.chunkedUploadMaxOpenSessionsPerUser, value).ok).toBe(true);
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...fileSettingsRegistry.keys()].sort()).toEqual(
      [
        'file.archive.compressionRatioThreshold',
        'file.archive.looseMaxFiles',
        'file.archive.maxEntryCount',
        'file.archive.maxExtractedSizeMb',
        'file.archive.maxNestingDepth',
        'file.archive.maxPasswordCandidates',
        'file.archive.repackMaxEntries',
        'file.archive.repackMaxTotalMb',
        'file.archive.replySkippedMaxNames',
        'file.chunkedUploadMaxOpenSessionsPerUser',
        'file.compose.enabled',
        'file.compose.maxConcurrent',
        'file.compose.maxConcurrentPerUser',
        'file.compose.maxWaitMs',
        'file.compose.maxWaiting',
        'file.compose.yieldPollMs',
        'file.compose.yieldToShortMs',
        'file.link.downloadTimeoutMs',
        'file.link.imageTimeoutSeconds',
        'file.link.maxImageMegapixels',
        'file.link.maxImageSidePx',
        'file.link.maxRenderChars',
        'file.link.maxTableCells',
        'file.link.maxTableColumns',
        'file.link.pageReadTimeoutMs',
        'file.link.maxDocumentTableCells',
        'file.link.maxDownloadMb',
        'file.link.smallerScalePercent',
        'file.webPictures.downloadTimeoutMs',
        'file.webPictures.maxDownloadMb',
        'file.webPictures.maxMegapixels',
        'file.webPictures.maxSidePx',
        'file.webPictures.minSidePx',
        'file.webPictures.retentionDays',
        'file.manage.confirmTtlSeconds',
        'file.manage.deleteMaxFiles',
        'file.manage.enabled',
        'file.manage.scanMaxRows',
        'file.manage.searchMaxResults',
        'file.paygFinalizeReplayBatchSize',
        'file.paygFinalizeReplayIntervalMs',
        'file.paygFinalizeRetryBaseDelayMs',
        'file.paygFinalizeRetryMaxDelayMs',
        'file.paygFinalizeRetryMaxPending',
        'file.transform.maxConcurrent',
        'file.transform.maxConcurrentPerUser',
        'file.transform.maxFormats',
        'file.transform.maxWaiting',
        'file.transform.maxWaitingPerUser',
        'file.transform.maxWaitMs',
        'file.transform.platformSourcesEnabled',
        'file.transform.replayMinutes',
        'file.stt.silencePeakDb',
        'file.stt.faintAudioPeakDb',
        'file.stt.callsPerCandidate',
        'file.stt.contextMaxChars',
        'file.stt.easyLanguageModel',
        'file.stt.hardLanguageModel',
        'file.stt.hardLanguageSet',
        'file.stt.hintsEnabled',
        'file.stt.maxAudioBytes',
        'file.stt.maxProviderCalls',
        'file.stt.normalizeAudio',
        'file.stt.providerOrder',
        'file.stt.providerTimeoutMs',
        'file.stt.rateLimitBackoffMs',
        'file.stt.recheckEnabled',
        'file.stt.recheckMaxPerJob',
        'file.stt.recheckModel',
        'file.stt.refusedProviderCooldownMs',
        'file.stt.riskThreshold',
      ].sort(),
    );
  });

  describe('archive keys (ADR-312)', () => {
    it('keeps the old ZIP_* env defaults, so the deploy changes nothing', () => {
      expect(settings.archiveMaxExtractedSizeMb.default).toBe(500);
      expect(settings.archiveMaxEntryCount.default).toBe(10_000);
      expect(settings.archiveMaxNestingDepth.default).toBe(5);
      expect(settings.archiveCompressionRatioThreshold.default).toBe(1_000);
      expect(settings.archiveReplySkippedMaxNames.default).toBe(10);
    });

    it('only lets an admin tighten the four bomb bounds', () => {
      for (const definition of [
        settings.archiveMaxExtractedSizeMb,
        settings.archiveMaxEntryCount,
        settings.archiveMaxNestingDepth,
        settings.archiveCompressionRatioThreshold,
      ]) {
        expect(definition.max).toBe(definition.default);
        expect(validateValue(definition, definition.default + 1).ok).toBe(false);
      }
    });

    // Packing holds the copied files and the new archive in the 1 GiB staging tmpfs at once, and each
    // file takes at least one 4 KiB page.
    it('offers no re-pack size the staging area cannot hold', () => {
      const mib = 1024 * 1024;
      const peak =
        2 * settings.archiveRepackMaxTotalMb.max * mib +
        settings.archiveRepackMaxEntries.max * 4096;

      expect(peak).toBeLessThan(1024 * mib * 0.9);
    });

    it.each([
      ['repackMaxTotalMb', 0],
      ['repackMaxTotalMb', 401],
      ['repackMaxEntries', 0],
      ['maxPasswordCandidates', 0],
      ['maxPasswordCandidates', 11],
      ['looseMaxFiles', 0],
      ['looseMaxFiles', 51],
      ['replySkippedMaxNames', 0],
      ['replySkippedMaxNames', 51],
    ])('refuses %s = %s', (name, value) => {
      const definition = fileSettingsRegistry.get(`file.archive.${name}`);
      expect(definition).toBeDefined();
      if (definition !== undefined) {
        expect(validateValue(definition, value).ok).toBe(false);
      }
    });
  });

  describe('speech to text keys (2026-12-16)', () => {
    it('keeps the old constants as the defaults, so the deploy changes nothing', () => {
      expect(settings.sttProviderTimeoutMs.default).toBe(120_000);
      expect(settings.sttMaxProviderCalls.default).toBe(4);
      expect(settings.sttCallsPerCandidate.default).toBe(2);
      expect(settings.sttRateLimitBackoffMs.default).toBe(2_000);
      expect(settings.sttRefusedProviderCooldownMs.default).toBe(60_000);
      expect(settings.sttMaxAudioBytes.default).toBe(12 * 1024 * 1024);
    });

    it('seeds the new accuracy keys as the owner decided', () => {
      expect(settings.sttHintsEnabled.default).toBe(true);
      expect(settings.sttNormalizeAudio.default).toBe(true);
      expect(settings.sttRecheckEnabled.default).toBe(true);
      expect(settings.sttContextMaxChars.default).toBe(600);
      expect(settings.sttRecheckMaxPerJob.default).toBe(1);
      expect(settings.sttRiskThreshold.default).toBe(0.35);
      expect(settings.sttHardLanguageSet.default).toBe('dialect-heavy');
      expect(settings.sttHardLanguageModel.default).toBe('gemini-3.1-flash-lite');
      expect(settings.sttEasyLanguageModel.default).toBe('gemini-2.5-flash-lite');
      expect(settings.sttRecheckModel.default).toBe('gemini-3-flash-preview');
    });

    it('pins the bounds the owner named: context 0-2000, re-check calls 0-3', () => {
      expect([settings.sttContextMaxChars.min, settings.sttContextMaxChars.max]).toEqual([0, 2000]);
      expect([settings.sttRecheckMaxPerJob.min, settings.sttRecheckMaxPerJob.max]).toEqual([0, 3]);
      expect([settings.sttRiskThreshold.min, settings.sttRiskThreshold.max]).toEqual([0.05, 1]);
    });

    it('only lowers the audio cost cap, never raises it', () => {
      expect(settings.sttMaxAudioBytes.max).toBe(settings.sttMaxAudioBytes.default);
      expect(validateValue(settings.sttMaxAudioBytes, 12 * 1024 * 1024 + 1).ok).toBe(false);
      expect(validateValue(settings.sttMaxAudioBytes, 6 * 1024 * 1024).ok).toBe(true);
    });

    it.each([
      ['recheckMaxPerJob', -1],
      ['recheckMaxPerJob', 4],
      ['contextMaxChars', 2001],
      ['contextMaxChars', -1],
      ['riskThreshold', 0],
      ['riskThreshold', 1.5],
      ['maxProviderCalls', 0],
      ['maxProviderCalls', 9],
      ['callsPerCandidate', 4],
    ])('refuses %s = %s and never clamps it', (name, value) => {
      const definition = fileSettingsRegistry.get(`file.stt.${name}`);
      expect(definition).toBeDefined();
      if (definition !== undefined) {
        expect(validateValue(definition, value).ok).toBe(false);
      }
    });

    it('accepts the edges of the bounds', () => {
      expect(validateValue(settings.sttRecheckMaxPerJob, 0).ok).toBe(true);
      expect(validateValue(settings.sttRecheckMaxPerJob, 3).ok).toBe(true);
      expect(validateValue(settings.sttContextMaxChars, 2000).ok).toBe(true);
      expect(validateValue(settings.sttRiskThreshold, 0.35).ok).toBe(true);
      expect(validateValue(settings.sttHardLanguageSet, 'arabic-only').ok).toBe(true);
      expect(validateValue(settings.sttHardLanguageSet, 'everything').ok).toBe(false);
    });

    it('names every model key as an audio-transcription model for the shared picker', () => {
      for (const key of [
        'sttHardLanguageModel',
        'sttEasyLanguageModel',
        'sttRecheckModel',
      ] as const) {
        expect(settings[key].modelRole).toBe('audio-transcription');
      }
    });
  });
});
