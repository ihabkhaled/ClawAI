import { combineRegistries, defineRegistry } from '@claw/shared-settings';
import { FILE_CAPABILITY_MATRIX, FileEngineId, FileOwnerService } from '@claw/shared-types';

import {
  clampJobLimits,
  CONVERT_REGISTRIES,
  convertAudioSettings,
  defaultJobSettings,
  ENGINE_SETTINGS,
  ENGINE_SWITCHES,
  jobLimitsFor,
  mailMergeSettings,
  queueLimitsFor,
  settingValues,
} from '..';

const MB = 1_048_576;

describe('job limits', () => {
  const values = defaultJobSettings();

  it('keeps media short and small by default', () => {
    expect(jobLimitsFor(FileEngineId.VIDEO, values)).toMatchObject({
      maxDurationSec: 60,
      maxInputBytes: 25 * MB,
      maxVideoHeight: 720,
      timeoutMs: 120_000,
    });
    expect(jobLimitsFor(FileEngineId.AUDIO, values)).toMatchObject({
      maxDurationSec: 300,
      maxInputBytes: 15 * MB,
    });
    expect(queueLimitsFor(FileEngineId.VIDEO, values).concurrency).toBe(1);
    expect(queueLimitsFor(FileEngineId.DATA, values).concurrency).toBe(2);
  });

  it('never lets a caller pass a ceiling', () => {
    const huge = Object.fromEntries(
      Object.keys(jobLimitsFor(FileEngineId.DATA, values)).map((name) => [name, 1e15]),
    ) as ReturnType<typeof jobLimitsFor>;
    expect(clampJobLimits(huge)).toMatchObject({ timeoutMs: 900_000, maxInputBytes: 200 * MB });
  });
});

describe('engine settings', () => {
  it('uses what an admin set, held to its bounds, and the default for the rest', () => {
    const values = settingValues(convertAudioSettings, {
      'convert.audio.mp3.enabled': false,
      'convert.audio.maxGainDb': 1e9,
      'convert.audio.lastCueSec': -5,
      'convert.audio.maxSources': true,
      'convert.audio.unknown': 7,
    });
    expect(values).toMatchObject({
      mp3Enabled: false,
      wavEnabled: true,
      maxGainDb: 60,
      lastCueSec: 1,
      maxSources: 10,
    });
    expect(settingValues(mailMergeSettings).allowEmptyValues).toBe(false);
  });

  it('refuses a value that is not a number', () => {
    const sent = { 'convert.audio.maxGainDb': Number.NaN };
    expect(settingValues(convertAudioSettings, sent).maxGainDb).toBe(30);
  });

  it('hosts beside the settings of another service, with no key twice', () => {
    const hosted = combineRegistries(defineRegistry('file', {}), ...CONVERT_REGISTRIES);
    expect(hosted.scopes).toEqual(['file', 'convert', 'office-edit']);
    expect(hosted.has('convert.video.slideshow.enabled')).toBe(true);
    expect(hosted.has('office-edit.maxOperations')).toBe(true);
  });

  it('has settings and one switch for every engine the matrix sends to the worker', () => {
    const engines = new Set(
      FILE_CAPABILITY_MATRIX.filter((row) => row.owner === FileOwnerService.CONVERT_WORKER).map(
        (row) => row.engine,
      ),
    );
    expect([...ENGINE_SETTINGS.keys()].sort()).toEqual([...engines].sort());
    expect([...ENGINE_SWITCHES.keys()].sort()).toEqual([...engines].sort());
  });
});
