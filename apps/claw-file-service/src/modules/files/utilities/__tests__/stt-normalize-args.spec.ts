import { describe, expect, it } from 'vitest';
import { buildSpeechNormalizeArgs } from '../media-args.utility';
import {
  AUDIO_PROBE_FORMAT_WHITELIST,
  MEDIA_PROTOCOL_WHITELIST,
} from '../../constants/video-processing.constants';

describe('buildSpeechNormalizeArgs', () => {
  const args = buildSpeechNormalizeArgs('/tmp/job/input', '/tmp/job/speech.mp3');
  const at = (flag: string): string | undefined => args[args.indexOf(flag) + 1];

  it('is an argument array with both whitelists before the only input', () => {
    expect(Array.isArray(args)).toBe(true);
    expect(args.every((arg) => typeof arg === 'string')).toBe(true);
    expect(at('-protocol_whitelist')).toBe(MEDIA_PROTOCOL_WHITELIST);
    expect(at('-format_whitelist')).toBe(AUDIO_PROBE_FORMAT_WHITELIST);
    expect(args.indexOf('-protocol_whitelist')).toBeLessThan(args.indexOf('-i'));
    expect(args.indexOf('-format_whitelist')).toBeLessThan(args.indexOf('-i'));
    expect(args.filter((arg) => arg === '-i')).toHaveLength(1);
    expect(at('-i')).toBe('/tmp/job/input');
  });

  it('allows no network protocol and no playlist demuxer', () => {
    expect(at('-protocol_whitelist')).not.toMatch(/http|tcp|udp|concat|subfile|rtmp/u);
    expect(at('-format_whitelist')).not.toMatch(/hls|concat|dash/u);
  });

  it('converts to 16 kHz mono MP3 with loudness normalisation, audio only', () => {
    expect(at('-ar')).toBe('16000');
    expect(at('-ac')).toBe('1');
    expect(at('-af')).toContain('loudnorm');
    expect(at('-c:a')).toBe('libmp3lame');
    expect(at('-f')).toBe('mp3');
    expect(args).toEqual(expect.arrayContaining(['-vn', '-sn', '-dn', '-nostdin']));
    expect(args.at(-1)).toBe('/tmp/job/speech.mp3');
  });

  it('never carries a shell metacharacter outside the two paths', () => {
    const others = args.filter((arg) => arg !== '/tmp/job/input' && arg !== '/tmp/job/speech.mp3');
    expect(others.join(' ')).not.toMatch(/[;&|`$><]/u);
  });
});
