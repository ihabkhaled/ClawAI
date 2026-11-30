// Pauses are measured in the audio TRANSCRIBE already holds: no model and no second decode. Narration
// runs over music, so a pause is quiet next to its own chunk, not below a fixed level.
import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { highlightWavPauses } from '../utilities/highlight-speech-pause.utility';

const RATE = 16_000;
const VOICE = 9_000;

/** `[milliseconds, amplitude]` parts of a tone, as 16 kHz mono WAV. */
function wavOf(parts: readonly (readonly [number, number])[]): Buffer {
  const samples = parts.flatMap(([ms, amplitude]) =>
    Array.from({ length: (RATE * ms) / 1_000 }, (_u, index) =>
      Math.round(amplitude * Math.sin(index / 3)),
    ),
  );
  const pcm = Buffer.alloc(samples.length * 2);
  for (const [index, value] of samples.entries()) pcm.writeInt16LE(value, index * 2);
  return pcmToWav(pcm, RATE, 1);
}

describe('highlight speech pauses', () => {
  it('finds a pause under a music bed that no fixed silence level would', () => {
    // The bed is about -30 dBFS, above the -35 dB a silence filter would need.
    const music = 1_500;
    const pauses = highlightWavPauses(
      wavOf([
        [3_000, VOICE],
        [600, music],
        [3_000, VOICE],
        [900, music],
        [2_000, VOICE],
      ]),
      10_000,
    );
    expect(pauses).toEqual([
      { startMs: 13_000, endMs: 13_600 },
      { startMs: 16_600, endMs: 17_500 },
    ]);
  });

  it('finds digital silence and ignores a gap too short to be a pause', () => {
    const pauses = highlightWavPauses(
      wavOf([
        [2_000, VOICE],
        [120, 0],
        [2_000, VOICE],
        [500, 0],
        [2_000, VOICE],
      ]),
      0,
    );
    expect(pauses).toEqual([{ startMs: 4_120, endMs: 4_620 }]);
  });

  it('claims no pause when the level never drops', () => {
    expect(highlightWavPauses(wavOf([[5_000, VOICE]]), 0)).toEqual([]);
  });

  it('says nothing was measured for bytes that are not 16-bit PCM WAV', () => {
    expect(highlightWavPauses(Buffer.from('not a wav at all'), 0)).toBeNull();
    expect(highlightWavPauses(Buffer.alloc(0), 0)).toBeNull();
    expect(highlightWavPauses(wavOf([[1_000, VOICE]]).subarray(0, 30), 0)).toBeNull();
  });

  it('stays fast on the largest chunk it is given', () => {
    const wav = pcmToWav(Buffer.alloc(2 * 1024 * 1024), RATE, 1);
    const started = performance.now();
    highlightWavPauses(wav, 0);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
