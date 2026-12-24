import { describe, expect, it, vi } from 'vitest';
import { isNoSpeechTranscript } from '../transcript-speech.utility';

const level = (db: number | null) => vi.fn(() => Promise.resolve(db));

describe('isNoSpeechTranscript', () => {
  it.each([
    '00:02\n00:04',
    '00:00 00:01 00:02',
    '[00:02]\n[00:04]',
    '[00:00] [Music]',
    '[00:00] 00:02\n[00:03] 00:04',
    '(applause)',
    '♪ ♪',
    '...',
  ])('reads %j as no speech, however loud the track is', async (text) => {
    await expect(isNoSpeechTranscript(text, -35, level(-3))).resolves.toBe(true);
  });

  it.each([
    '0100 555 1234',
    '(555) 123-4567',
    '٠١٠٠ ٥٥٥ ١٢٣٤',
    '۰۹۱۲ ۳۴۵',
    '०९८ ७६५',
    '[00:00] 0100 555\n[00:03] 1234',
    '10:30',
    '42',
  ])('keeps the numbers %j when the track is loud enough to hold a voice', async (text) => {
    await expect(isNoSpeechTranscript(text, -35, level(-12))).resolves.toBe(false);
  });

  it.each(['42', '00:02', '[00:00] 1 2 3', '٤٢'])(
    'reads the numbers %j over faint audio as no speech',
    async (text) => {
      await expect(isNoSpeechTranscript(text, -35, level(-45.5))).resolves.toBe(true);
    },
  );

  it('keeps numbers when the level could not be measured', async () => {
    await expect(isNoSpeechTranscript('42', -35, level(null))).resolves.toBe(false);
  });

  it('follows the configured level', async () => {
    await expect(isNoSpeechTranscript('42', -50, level(-45.5))).resolves.toBe(false);
    await expect(isNoSpeechTranscript('42', -40, level(-45.5))).resolves.toBe(true);
  });

  it('keeps words without measuring anything', async () => {
    const peak = level(-60);
    await expect(isNoSpeechTranscript('[00:01] مرحبا', -35, peak)).resolves.toBe(false);
    expect(peak).not.toHaveBeenCalled();
  });
});
