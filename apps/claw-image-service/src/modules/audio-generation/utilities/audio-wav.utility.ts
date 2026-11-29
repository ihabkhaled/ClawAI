import {
  GEMINI_TTS_CHANNELS,
  GEMINI_TTS_DEFAULT_SAMPLE_RATE,
  PCM_BITS_PER_SAMPLE,
  PCM_BYTES_PER_SAMPLE,
  PCM_SAMPLE_RATE_PATTERN,
  WAV_CHUNK_HEADER_BYTES,
  WAV_FIRST_CHUNK_OFFSET,
  WAV_FMT_BYTE_RATE_OFFSET,
  WAV_FMT_CHUNK_BYTES,
  WAV_FORMAT_PCM,
  WAV_HEADER_BYTES,
} from '../constants/audio-generation.constants';
import type { AudioClip } from '../types/audio-generation.types';

/**
 * Wraps raw 16-bit little-endian PCM (what Gemini TTS returns as
 * `audio/L16;codec=pcm;rate=24000`) in a canonical 44-byte RIFF/WAVE header so a
 * browser `<audio>` element and file-service's magic-byte check both accept it. A
 * trailing partial sample frame is dropped rather than letting the header lie.
 */
export function pcm16ToWav(pcm: Buffer, sampleRate: number, channels: number): Buffer {
  const blockAlign = channels * PCM_BYTES_PER_SAMPLE;
  const dataLength = pcm.length - (pcm.length % blockAlign);
  const header = Buffer.alloc(WAV_HEADER_BYTES);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(WAV_HEADER_BYTES - 8 + dataLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(WAV_FMT_CHUNK_BYTES, 16);
  header.writeUInt16LE(WAV_FORMAT_PCM, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(PCM_BITS_PER_SAMPLE, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataLength, 40);
  return Buffer.concat([header, pcm.subarray(0, dataLength)]);
}

/** The sample rate a PCM mime type declares (`...;rate=24000`), else Gemini's default. */
export function pcmSampleRate(mimeType: string): number {
  const match = PCM_SAMPLE_RATE_PATTERN.exec(mimeType);
  const rate = match === null ? Number.NaN : Number.parseInt(match[1] ?? '', 10);
  return Number.isInteger(rate) && rate > 0 ? rate : GEMINI_TTS_DEFAULT_SAMPLE_RATE;
}

/** Whole seconds of a PCM16 mono clip, rounded up so a short clip never reads as 0. */
export function pcmDurationSeconds(pcmBytes: number, sampleRate: number, channels: number): number {
  const bytesPerSecond = sampleRate * channels * PCM_BYTES_PER_SAMPLE;
  return Math.max(1, Math.ceil(pcmBytes / bytesPerSecond));
}

/** RIFF....WAVE. Anything else is taken as the default container, MP3. */
export function looksLikeWav(bytes: Buffer): boolean {
  return bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF';
}

/** Gemini speech audio as a WAV: a finished one is kept byte for byte, raw PCM gets a header. */
export function toWavClip(audio: Buffer, mimeType: string): AudioClip {
  if (looksLikeWav(audio)) {
    return { bytes: audio, durationSeconds: wavDurationSeconds(audio) };
  }
  const rate = pcmSampleRate(mimeType);
  return {
    bytes: pcm16ToWav(audio, rate, GEMINI_TTS_CHANNELS),
    durationSeconds: pcmDurationSeconds(audio.length, rate, GEMINI_TTS_CHANNELS),
  };
}

/**
 * Whole seconds of a finished WAV (Gemini 3.8 TTS), from its `fmt ` byte rate and `data` size. Other
 * chunks (Google appends a C2PA provenance chunk) are skipped; an unreadable header reads as 1.
 */
export function wavDurationSeconds(wav: Buffer): number {
  let byteRate = 0;
  let offset = WAV_FIRST_CHUNK_OFFSET;
  while (offset + WAV_CHUNK_HEADER_BYTES <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + WAV_CHUNK_HEADER_BYTES;
    if (id === 'fmt ' && body + WAV_FMT_CHUNK_BYTES <= wav.length) {
      byteRate = wav.readUInt32LE(body + WAV_FMT_BYTE_RATE_OFFSET);
    }
    if (id === 'data' && byteRate > 0) {
      return Math.max(1, Math.ceil(Math.min(size, wav.length - body) / byteRate));
    }
    offset = body + size + (size % 2);
  }
  return 1;
}
