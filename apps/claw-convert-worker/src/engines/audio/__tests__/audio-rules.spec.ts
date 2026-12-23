import { convertAudioSettings } from '@claw/shared-convert';
import {
  FileErrorCode,
  FileFormat,
  type FileOp,
  FileOpType,
  FileQuality,
} from '@claw/shared-types';

import { audioEngine } from '../audio.engine';
import type { AudioPlan } from '../audio.types';
import { filterGraph, tempoChain } from '../audio-args.utility';
import { firstBitrate, sampleRateFor } from '../audio-bitrate.utility';
import { planAudio } from '../audio-plan.utility';
import { audioSwitchRefusal, defaultAudioSettings } from '../audio-switches.utility';

describe('audio engine support table', () => {
  it('takes audio and video in, audio out, and refuses the rest', () => {
    expect(audioEngine.supports(FileFormat.MP4, null, FileFormat.MP3)).toBe(true);
    expect(audioEngine.supports(FileFormat.WAV, null, FileFormat.OPUS)).toBe(true);
    expect(audioEngine.supports(FileFormat.MP3, null, FileFormat.MP4)).toBe(false);
    expect(audioEngine.supports(FileFormat.PDF, null, FileFormat.MP3)).toBe(false);
    expect(audioEngine.supports(FileFormat.MP3, { type: FileOpType.MUTE }, FileFormat.MP3)).toBe(
      false,
    );
  });

  it('writes subtitles from timed text only, never to the same format', () => {
    expect(audioEngine.supports(FileFormat.TXT, null, FileFormat.SRT)).toBe(true);
    expect(audioEngine.supports(FileFormat.SRT, null, FileFormat.VTT)).toBe(true);
    expect(audioEngine.supports(FileFormat.SRT, null, FileFormat.SRT)).toBe(false);
    expect(audioEngine.supports(FileFormat.MP3, null, FileFormat.SRT)).toBe(false);
  });
});

describe('audio plan', () => {
  it('collects the ops and defaults to stripping metadata', () => {
    const plan = planAudio(
      [
        { type: FileOpType.TRIM, startSec: 1 },
        { type: FileOpType.SPEED, factor: 1.5 },
        { type: FileOpType.MERGE, order: [2, 1] },
      ],
      2,
    );
    expect(plan).toMatchObject({
      ok: true,
      value: { merge: [1, 0], speed: 1.5, trim: { startSec: 1 }, keepMetadata: false },
    });
  });

  it.each([
    [[{ type: FileOpType.SPEED, factor: 100 }], FileErrorCode.LIMIT_EXCEEDED],
    [[{ type: FileOpType.SPEED, factor: Number.NaN }], FileErrorCode.LIMIT_EXCEEDED],
    [[{ type: FileOpType.SPEED, factor: -1 }], FileErrorCode.LIMIT_EXCEEDED],
    [[{ type: FileOpType.VOLUME, gainDb: 500 }], FileErrorCode.LIMIT_EXCEEDED],
    [[{ type: FileOpType.MERGE, order: [1, 1] }], FileErrorCode.SOURCE_MISSING],
    [[{ type: FileOpType.MERGE, order: [1, 9] }], FileErrorCode.SOURCE_MISSING],
    [[{ type: FileOpType.MUTE }], FileErrorCode.UNSUPPORTED_FORMAT],
    [
      [
        { type: FileOpType.VOLUME, gainDb: 1 },
        { type: FileOpType.VOLUME, gainDb: 1 },
      ],
      FileErrorCode.UNSUPPORTED_FORMAT,
    ],
  ] as [FileOp[], FileErrorCode][])('refuses hostile ops %j', (ops, errorCode) => {
    expect(planAudio(ops, 2)).toMatchObject({ ok: false, errorCode });
  });
});

describe('ffmpeg arguments', () => {
  it('chains tempo factors inside the filter range', () => {
    expect(tempoChain(1)).toEqual([]);
    expect(tempoChain(4)).toEqual([2, 2]);
    expect(tempoChain(0.25)).toEqual([0.5, 0.5]);
  });

  it('builds a graph from numbers only', () => {
    const source = {
      path: '/x/a; rm -rf',
      durationSec: 2,
      notes: [] as string[],
      probe: {
        formatName: 'mp3',
        codec: 'mp3',
        codecTag: '',
        sampleRate: 44_100,
        channels: 2,
        bits: 0,
        declaredSec: 2,
        hasTags: false,
      },
    };
    const graph = filterGraph({
      sources: [source, source],
      trim: { startSec: 1, endSec: 3 },
      gainDb: 6,
      speed: 2,
      keepMetadata: false,
      sampleRate: 44_100,
      channels: 2,
      bitrateKbps: 192,
      targetBytes: null,
      minBitrateKbps: 32,
      isReduced: false,
      expectedSec: 1,
    });
    expect(graph).not.toContain('rm -rf');
    expect(graph).toContain('concat=n=2:v=0:a=1,atrim=start=1.0000:end=3.0000');
    expect(graph).toContain('atempo=2.0000,volume=6.0000dB,alimiter');
  });
});

describe('bitrates the encoders take', () => {
  const values = { ...defaultAudioSettings(), defaultBitrateKbps: 320, minBitrateKbps: 8 };
  const plan = (targetBytes?: number): AudioPlan => ({
    merge: null,
    trim: null,
    gainDb: 0,
    speed: 1,
    compress: targetBytes === undefined ? null : { targetBytes },
    keepMetadata: false,
  });

  it('holds mono Vorbis and Opus below what they refuse', () => {
    expect(firstBitrate(plan(), FileFormat.OGG, 1, values, 60)).toBe(224);
    expect(firstBitrate(plan(), FileFormat.OGG, 2, values, 60)).toBe(320);
    const opus = { ...values, mediumBitrateKbps: 256 };
    expect(firstBitrate(plan(), FileFormat.OPUS, 1, opus, 60)).toBe(256);
    expect(firstBitrate(plan(), FileFormat.MP3, 1, values, 60)).toBe(320);
  });

  it('gives stereo Vorbis a lower sample rate below 48 kbps, and never less than 32', () => {
    expect(firstBitrate(plan(1000), FileFormat.OGG, 2, values, 60)).toBe(32);
    expect(sampleRateFor(FileFormat.OGG, 44_100, 2, 40)).toBe(24_000);
    expect(sampleRateFor(FileFormat.OGG, 44_100, 2, 48)).toBe(44_100);
    expect(sampleRateFor(FileFormat.OGG, 8000, 1, 32)).toBe(44_100);
  });
});

describe('audio settings', () => {
  const values = defaultAudioSettings();
  const request = { inputs: [FileFormat.WAV], output: FileFormat.MP3, ops: [] };

  it('has every switch on by default', () => {
    expect(audioSwitchRefusal(request, values)).toBeNull();
  });

  it('names the switch or number that refuses a job', () => {
    const { settings } = convertAudioSettings;
    expect(audioSwitchRefusal(request, { ...values, mp3Enabled: false })).toBe(
      settings.mp3Enabled.key,
    );
    expect(
      audioSwitchRefusal(
        { ...request, inputs: [FileFormat.MP4] },
        { ...values, extractEnabled: false },
      ),
    ).toBe(settings.extractEnabled.key);
    expect(
      audioSwitchRefusal(
        { ...request, ops: [{ type: FileOpType.COMPRESS, quality: FileQuality.LOW }] },
        { ...values, compressEnabled: false },
      ),
    ).toBe(settings.compressEnabled.key);
    expect(
      audioSwitchRefusal({ ...request, ops: [{ type: FileOpType.SPEED, factor: 3.5 }] }, values),
    ).toBe(settings.maxSpeedPercent.key);
  });
});
