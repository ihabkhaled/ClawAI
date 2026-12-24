/** SoX, FAAD, opusdec and MediaInfo open every output the worker's ffmpeg wrote. */
import path from 'node:path';

export const packages = ['sox', 'libsox-fmt-all', 'faad', 'opus-tools', 'mediainfo'];

const RATE = 48_000;
const CONTAINERS = {
  mp3: 'MPEG Audio',
  wav: 'Wave',
  m4a: 'MPEG-4',
  ogg: 'Ogg',
  opus: 'Ogg',
  flac: 'FLAC',
};

/** SoX has no decoder for these two. */
const TO_WAV = {
  m4a: (at, wav) => ['faad', ['-q', '-o', wav, at]],
  opus: (at, wav) => ['opusdec', ['--quiet', at, wav]],
};

function samplesOf(at, format, tool) {
  const [program, args] = TO_WAV[format]?.(at, `/tmp/${path.basename(at)}.wav`) ?? [];
  if (program) tool(program, args);
  const source = program ? args.at(format === 'm4a' ? 2 : -1) : at;
  const raw = ['-t', 'raw', '-e', 'floating-point', '-b', '32', '-c', '1', '-r', String(RATE), '-'];
  const bytes = tool('sox', ['-V1', source, ...raw]).stdout;
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
}

function pitch(samples) {
  let crossings = 0;
  for (let at = 1; at < samples.length; at += 1) {
    if (samples[at - 1] < 0 && samples[at] >= 0) crossings += 1;
  }
  return crossings / (samples.length / RATE);
}

export async function run(output, at, tool) {
  const container = CONTAINERS[output.format];
  if (container === undefined) return;
  const said = JSON.parse(tool('mediainfo', ['--Output=JSON', at]).stdout.toString('utf8'));
  const [general, ...tracks] = said.media.track;
  if (general.Format !== container || tracks.length !== 1 || tracks[0]['@type'] !== 'Audio') {
    const found = tracks.map((track) => track['@type']).join();
    throw new Error(`MediaInfo says ${String(general.Format)}: ${found}`);
  }
  if (output.seconds === undefined) return;
  if (output.isSilent && output.format === 'm4a') {
    // FAAD cannot open an MP4 whose frames all have one size, which silence gives.
    if (Math.abs(Number(general.Duration) - output.seconds) > 0.15) {
      throw new Error(`MediaInfo says ${String(general.Duration)} seconds`);
    }
    return;
  }
  const samples = samplesOf(at, output.format, tool);
  const seconds = samples.length / RATE;
  // SoX plays the two padding frames of an MP3 too, 0.17 seconds at 8 kHz; players skip them.
  if (Math.abs(seconds - output.seconds) > (output.format === 'mp3' ? 0.2 : 0.15)) {
    throw new Error(`${String(seconds)} seconds, wanted ${String(output.seconds)}`);
  }
  if (output.tone === undefined) return;
  // One second, past the same padding.
  const end = Math.min(1.25 * RATE, samples.length - 0.05 * RATE);
  const heard = pitch(samples.subarray(0.25 * RATE, end));
  if (Math.abs(heard - output.tone) > output.tone * 0.04) {
    throw new Error(`${String(heard)} Hz, wanted ${String(output.tone)}`);
  }
}
