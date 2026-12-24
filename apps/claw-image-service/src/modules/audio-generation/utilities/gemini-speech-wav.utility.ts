import {
  PCM_BYTES_PER_SAMPLE,
  WAV_CHUNK_HEADER_BYTES,
  WAV_FIRST_CHUNK_OFFSET,
  WAV_FMT_CHANNELS_OFFSET,
  WAV_FMT_CHUNK_BYTES,
  WAV_FMT_SAMPLE_RATE_OFFSET,
} from '../constants/audio-generation.constants';
import type { AudioClip } from '../types/audio-generation.types';
import type { ParsedWav } from '../types/gemini-speech.types';
import { pcm16ToWav } from './audio-wav.utility';

/** The PCM, rate and channel count of a finished WAV; other chunks (C2PA) are skipped. */
export function parseWav(wav: Buffer): ParsedWav | null {
  let sampleRate = 0;
  let channels = 0;
  let offset = WAV_FIRST_CHUNK_OFFSET;
  while (offset + WAV_CHUNK_HEADER_BYTES <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + WAV_CHUNK_HEADER_BYTES;
    if (id === 'fmt ' && body + WAV_FMT_CHUNK_BYTES <= wav.length) {
      channels = wav.readUInt16LE(body + WAV_FMT_CHANNELS_OFFSET);
      sampleRate = wav.readUInt32LE(body + WAV_FMT_SAMPLE_RATE_OFFSET);
    }
    if (id === 'data' && sampleRate > 0 && channels > 0) {
      return { sampleRate, channels, pcm: wav.subarray(body, Math.min(wav.length, body + size)) };
    }
    offset = body + size + (size % 2);
  }
  return null;
}

/** One WAV from several, in order. They must share a rate and channel count; otherwise null. */
export function joinWavClips(clips: AudioClip[]): AudioClip | null {
  const parsed: ParsedWav[] = [];
  for (const clip of clips) {
    const wav = parseWav(clip.bytes);
    if (wav === null) {
      return null;
    }
    parsed.push(wav);
  }
  const first = parsed[0];
  if (first === undefined) {
    return null;
  }
  if (parsed.some((p) => p.sampleRate !== first.sampleRate || p.channels !== first.channels)) {
    return null;
  }
  const pcm = Buffer.concat(parsed.map((p) => p.pcm));
  const bytesPerSecond = first.sampleRate * first.channels * PCM_BYTES_PER_SAMPLE;
  return {
    bytes: pcm16ToWav(pcm, first.sampleRate, first.channels),
    durationSeconds: Math.max(1, Math.ceil(pcm.length / bytesPerSecond)),
  };
}
