/* oxlint-disable security/detect-object-injection -- indexes are this file's own positions in number arrays */
import { DIGIT_LAYERS, DIGIT_MEANING, DIGIT_TOKENS, SPACE_TOKEN, WHITE } from './ocr.constants';
import { DIGIT_WEIGHTS } from './ocr-digit-weights.constants';
import type {
  OcrDigitLayer,
  OcrDigitNet,
  OcrDigitReading,
  OcrFoundToken,
  OcrGrayPicture,
  OcrSignal,
} from './ocr.types';

/** The readers, each taught on its own. */
export function loadDigitNets(): OcrDigitNet[] {
  return DIGIT_WEIGHTS.map((weights) => loadDigitNet(weights));
}

/** The weights as `train.py` wrote them: of every layer the scales, the biases, then the steps. */
function loadDigitNet(written: string): OcrDigitNet {
  const bytes = Buffer.from(written, 'base64');
  let at = 0;
  let inputs = 1;
  const floats = (count: number): number[] => {
    const read = Array.from({ length: count }, (_, index) => bytes.readFloatLE(at + index * 4));
    at += count * 4;
    return read;
  };
  return DIGIT_LAYERS.map((layer) => {
    const [scales, biases] = [floats(layer.outputs), floats(layer.outputs)];
    const each = inputs * layer.high * layer.wide;
    const weights = Float32Array.from(
      { length: layer.outputs * each },
      (_, index) => bytes.readInt8(at + index) * (scales[Math.floor(index / each)] ?? 0),
    );
    at += weights.length;
    inputs = layer.outputs;
    return { ...layer, weights, biases };
  });
}

/** One number for every channel: how strong it is along the whole line. */
function meanOf({ data, channels, height, width }: OcrSignal): OcrSignal {
  const size = height * width;
  const means = Float32Array.from({ length: channels }, (_, channel) => {
    const own = data.subarray(channel * size, (channel + 1) * size);
    return own.reduce((sum, value) => sum + value, 0) / size;
  });
  return { data: means, channels, height: 1, width: 1 };
}

/** Tells every place what the whole line looks like: one print, one kind of digits. */
function withContext(input: OcrSignal, layer: OcrDigitLayer): OcrSignal {
  const context = convolve(meanOf(input), layer).data;
  const size = input.height * input.width;
  const data = input.data.map((value, index) => value + (context[Math.floor(index / size)] ?? 0));
  return { ...input, data };
}

function convolve(input: OcrSignal, layer: OcrDigitLayer): OcrSignal {
  const { outputs, high, wide, pad, weights, biases } = layer;
  const { width } = input;
  const height = input.height + pad * 2 - high + 1;
  const size = width * height;
  const data = new Float32Array(outputs * size);
  const side = (wide - 1) / 2;
  let next = 0;
  for (let output = 0; output < outputs; output += 1) {
    const to = output * size;
    data.fill(biases[output] ?? 0, to, to + size);
    for (let from = 0; from < input.channels * input.height * width; from += input.height * width) {
      for (let down = -pad; down < high - pad; down += 1) {
        for (let along = -side; along <= side; along += 1) {
          const weight = weights[next] ?? 0;
          next += 1;
          for (let y = Math.max(0, -down); y < Math.min(height, input.height - down); y += 1) {
            const source = from + (y + down) * width + along;
            const target = to + y * width;
            const last = Math.min(width, width - along);
            for (let x = Math.max(0, -along); x < last; x += 1) {
              data[target + x] = (data[target + x] ?? 0) + weight * (input.data[source + x] ?? 0);
            }
          }
        }
      }
    }
  }
  return { data, channels: outputs, height, width };
}

/** Negative signals count as none, and of every small patch only the strongest one goes on. */
function strongest(input: OcrSignal, { poolHigh, poolWide }: OcrDigitLayer): OcrSignal {
  // The last step gives the scores of the tokens, as they are.
  if (poolHigh === 0) {
    return input;
  }
  const height = Math.floor(input.height / poolHigh);
  const width = Math.floor(input.width / poolWide);
  const data = new Float32Array(input.channels * height * width);
  for (let index = 0; index < data.length; index += 1) {
    const x = index % width;
    const row = Math.floor(index / width);
    const y = row % height;
    const from = (Math.floor(row / height) * input.height + y * poolHigh) * input.width;
    let most = 0;
    for (let down = 0; down < poolHigh; down += 1) {
      for (let along = 0; along < poolWide; along += 1) {
        const value = input.data[from + down * input.width + x * poolWide + along] ?? 0;
        most = value > most ? value : most;
      }
    }
    data[index] = most;
  }
  return { data, channels: input.channels, height, width };
}

/** For every step along the line how likely each token is there; token 0 is "nothing new". */
function likelihoods({ data, channels, width }: OcrSignal): Float32Array[] {
  return Array.from({ length: width }, (_, step) => {
    const scores = Float32Array.from(
      { length: channels },
      (_none, token) => data[token * width + step] ?? 0,
    );
    const most = Math.max(...scores);
    const powers = scores.map((score) => Math.exp(score - most));
    const total = powers.reduce((sum, power) => sum + power, 0);
    return powers.map((power) => power / total);
  });
}

/** Tokens that mean the same as one: digits by their value, and the marks between digits. */
function merged(likely: Float32Array): Float32Array {
  const same = new Float32Array(likely.length);
  for (const [token, share] of likely.entries()) {
    const as = DIGIT_MEANING[token] ?? 0;
    same[as] = (same[as] ?? 0) + share;
  }
  return same;
}

/** How likely the line says exactly these tokens, over every way to lay them along it. */
function certainty(steps: readonly Float32Array[], tokens: readonly number[]): number {
  const states = [0, ...tokens.flatMap((token) => [token, 0])];
  let ways = states.map((token, state) => (state < 2 ? (steps[0]?.[token] ?? 0) : 0));
  for (const likely of steps.slice(1)) {
    const before = ways;
    ways = states.map((token, state) => {
      const skips = token !== 0 && state > 1 && states[state - 2] !== token;
      const reached =
        (before[state] ?? 0) + (before[state - 1] ?? 0) + (skips ? (before[state - 2] ?? 0) : 0);
      return reached * (likely[token] ?? 0);
    });
  }
  return (ways.at(-1) ?? 0) + (tokens.length === 0 ? 0 : (ways.at(-2) ?? 0));
}

/** The tokens along the line, each with where it stands; a repeated one counts once until a pause. */
function foundTokens(
  steps: readonly Float32Array[],
  meant: readonly Float32Array[],
): OcrFoundToken[] {
  const found: OcrFoundToken[] = [];
  let last = 0;
  for (const [step, likely] of meant.entries()) {
    const own = steps[step] ?? likely;
    // A space means nothing in a number, but it is written down.
    const isSpace = own.indexOf(Math.max(...own)) === SPACE_TOKEN;
    const meaning = isSpace ? SPACE_TOKEN : likely.indexOf(Math.max(...likely));
    const one = found.at(-1);
    if (meaning !== 0 && meaning !== last) {
      found.push({ meaning, shares: own, from: step, to: step });
    } else if (meaning !== 0 && one !== undefined) {
      one.shares = one.shares.map((share, token) => share + (own[token] ?? 0));
      one.to = step;
    }
    last = meaning;
  }
  return found;
}

/** What one cut-out line says, and how sure that is: 0 to 1. */
export function readDigits(net: OcrDigitNet, line: OcrGrayPicture): OcrDigitReading {
  let signal: OcrSignal = {
    data: Float32Array.from(line.data, (value) => (WHITE - value) / WHITE),
    channels: 1,
    height: line.height,
    width: line.width,
  };
  for (const layer of net) {
    signal =
      layer.isContext === true
        ? withContext(signal, layer)
        : strongest(convolve(signal, layer), layer);
  }
  const steps = likelihoods(signal);
  const meant = steps.map(merged);
  const found = foundTokens(steps, meant);
  return {
    tokens: found.map(({ meaning, shares, from, to }) => {
      // Of the tokens with that meaning, the one that was seen.
      const alike = shares.map((share, token) =>
        token === meaning || DIGIT_MEANING[token] === meaning ? share : 0,
      );
      const token = alike.indexOf(Math.max(...alike));
      const total = alike.reduce((sum, share) => sum + share, 0);
      return {
        text: DIGIT_TOKENS.at(token - 1) ?? '',
        share: (alike[token] ?? 0) / total,
        left: from / steps.length,
        right: (to + 1) / steps.length,
      };
    }),
    confidence: certainty(
      meant,
      found.map(({ meaning }) => meaning).filter((meaning) => meaning !== SPACE_TOKEN),
    ),
  };
}
