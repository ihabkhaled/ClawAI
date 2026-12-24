import { ffmpegInput } from '../../core/media/ffmpeg.utility';
import { ATEMPO_MAX, ATEMPO_MIN, FILTER_DIGITS, LIMITER_CEILING } from './audio.constants';
import type { AudioOutputSpec, AudioRender } from './audio.types';

/** `atempo` factors whose product is the asked speed, each inside the filter's good range. */
export function tempoChain(speed: number): number[] {
  const factors: number[] = [];
  let rest = speed;
  while (rest < ATEMPO_MIN) {
    factors.push(ATEMPO_MIN);
    rest /= ATEMPO_MIN;
  }
  while (rest > ATEMPO_MAX) {
    factors.push(ATEMPO_MAX);
    rest /= ATEMPO_MAX;
  }
  if (rest !== 1) {
    factors.push(rest);
  }
  return factors;
}

/** The filters applied to the whole result, in a fixed order: trim, speed, volume. */
function effects(render: AudioRender): string[] {
  const filters: string[] = [];
  if (render.trim !== null) {
    const { startSec, endSec } = render.trim;
    filters.push(
      `atrim=start=${startSec.toFixed(FILTER_DIGITS)}:end=${endSec.toFixed(FILTER_DIGITS)}`,
      'asetpts=PTS-STARTPTS',
    );
  }
  filters.push(
    ...tempoChain(render.speed).map((factor) => `atempo=${factor.toFixed(FILTER_DIGITS)}`),
  );
  if (render.gainDb !== 0) {
    filters.push(`volume=${render.gainDb.toFixed(FILTER_DIGITS)}dB`);
  }
  if (render.gainDb > 0) {
    filters.push(`alimiter=limit=${String(LIMITER_CEILING)}:level=false`);
  }
  return filters;
}

/** Built from numbers only: each input is brought to one rate and layout, then joined. */
export function filterGraph(render: AudioRender): string {
  const layout = render.channels === 1 ? 'mono' : 'stereo';
  const rate = String(render.sampleRate);
  const chains = render.sources.map(
    (_, index) =>
      `[${String(index)}:a:0]aresample=${rate},` +
      `aformat=sample_rates=${rate}:channel_layouts=${layout},` +
      `asetpts=PTS-STARTPTS[a${String(index)}]`,
  );
  const labels = render.sources.map((_, index) => `[a${String(index)}]`).join('');
  const count = render.sources.length;
  const tail = effects(render);
  if (count > 1) {
    tail.unshift(`concat=n=${String(count)}:v=0:a=1`);
  }
  chains.push(`${labels}${tail.length > 0 ? tail.join(',') : 'anull'}[out]`);
  return chains.join(';');
}

function metadataArgs(keep: boolean): string[] {
  // Ogg keeps its tags on the stream, the others on the container.
  return keep
    ? ['-map_metadata', '0', '-map_metadata:s:a:0', '0:s:a:0']
    : ['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact'];
}

export function encodeArgs(render: AudioRender, spec: AudioOutputSpec, target: string): string[] {
  const bitrate =
    spec.hasBitrate && render.bitrateKbps !== null
      ? ['-b:a', `${String(render.bitrateKbps)}k`]
      : [];
  // Free VBR spends twice the asked bitrate on some sounds; a size to reach needs a bounded one.
  const vbr =
    spec.encoder === 'libopus' && render.targetBytes !== null ? ['-vbr', 'constrained'] : [];
  return [
    // A second try writes over the first.
    '-y',
    '-filter_threads',
    '1',
    '-filter_complex_threads',
    '1',
    ...render.sources.flatMap((source) => ['-threads', '1', ...ffmpegInput(source.path)]),
    '-filter_complex',
    filterGraph(render),
    '-map',
    '[out]',
    '-vn',
    '-sn',
    '-dn',
    '-map_chapters',
    '-1',
    ...metadataArgs(render.keepMetadata),
    '-c:a',
    spec.encoder,
    ...bitrate,
    ...vbr,
    '-threads',
    '1',
    '-f',
    spec.muxer,
    `file:${target}`,
  ];
}
