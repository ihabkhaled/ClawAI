// The aligner process is optional help: whatever it does, the caller gets times or null, never an
// error, and never waits past its limits (ADR-247).
import { HighlightAlignerProcessAdapter } from '../adapters/highlight-aligner-process.adapter';
import {
  HIGHLIGHT_WORD_TIMING_IDLE_MS,
  HIGHLIGHT_WORD_TIMING_PIECE_TIMEOUT_MS,
  HIGHLIGHT_WORD_TIMING_REST_MS,
} from '../constants/highlight-word-timing.constants';
import { HighlightWordAlignerService } from '../services/highlight-word-aligner.service';
import type {
  HighlightAlignerChild,
  HighlightAlignRequest,
} from '../types/highlight-word-timing.types';

type Behaviour = (request: HighlightAlignRequest, child: FakeChild) => void;

class FakeChild implements HighlightAlignerChild {
  readonly sent: HighlightAlignRequest[] = [];
  killed = false;
  private reply: (reply: unknown) => void = () => {};
  private exit: () => void = () => {};

  constructor(private readonly behaviour: Behaviour) {}

  send(request: HighlightAlignRequest): boolean {
    this.sent.push(request);
    this.behaviour(request, this);
    return true;
  }

  onReply(listener: (reply: unknown) => void): void {
    this.reply = listener;
  }

  onExit(listener: () => void): void {
    this.exit = listener;
  }

  kill(): void {
    this.killed = true;
    this.exit();
  }

  answer(reply: unknown): void {
    this.reply(reply);
  }
}

const WORDS = [{ startMs: 0, endMs: 200 }];
const answers: Behaviour = (request, child) => {
  queueMicrotask(() => child.answer({ id: request.id, failed: false, words: WORDS }));
};
const silent: Behaviour = () => {};

function build(behaviour: Behaviour, installed = true) {
  const children: FakeChild[] = [];
  const adapter = new HighlightAlignerProcessAdapter();
  vi.spyOn(adapter, 'isInstalled').mockReturnValue(installed);
  vi.spyOn(adapter, 'spawn').mockImplementation(() => {
    const child = new FakeChild(behaviour);
    children.push(child);
    return child;
  });
  return { service: new HighlightWordAlignerService(adapter), children };
}

const samples = new Float32Array(1_600);
const never = new AbortController().signal;

describe('HighlightWordAlignerService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers with the word times, and keeps one process for the next piece', async () => {
    const { service, children } = build(answers);

    await expect(service.align(samples, ['hi'], never)).resolves.toEqual(WORDS);
    await expect(service.align(samples, ['hi'], never)).resolves.toEqual(WORDS);

    expect(children).toHaveLength(1);
  });

  it('sends one piece at a time', async () => {
    const { service, children } = build(silent);
    const first = service.align(samples, ['one'], never);
    const second = service.align(samples, ['two'], never);
    await vi.waitFor(() => expect(children.at(0)?.sent).toHaveLength(1));

    const child = children.at(0);
    child?.answer({ id: child.sent.at(0)?.id, failed: false, words: WORDS });
    await expect(first).resolves.toEqual(WORDS);
    await vi.waitFor(() => expect(child?.sent).toHaveLength(2));
    child?.answer({ id: child.sent.at(1)?.id, failed: false, words: null });

    await expect(second).resolves.toBeNull();
  });

  it('never starts a process when the model is not in the image', async () => {
    const { service, children } = build(answers, false);

    await expect(service.align(samples, ['hi'], never)).resolves.toBeNull();

    expect(children).toHaveLength(0);
  });

  it('kills a process that does not answer in time', async () => {
    vi.useFakeTimers();
    const { service, children } = build(silent);
    const result = service.align(samples, ['hi'], never);

    await vi.advanceTimersByTimeAsync(HIGHLIGHT_WORD_TIMING_PIECE_TIMEOUT_MS + 1);

    await expect(result).resolves.toBeNull();
    expect(children.at(0)?.killed).toBe(true);
  });

  it('answers null when the process dies, and starts a new one next time', async () => {
    let calls = 0;
    const { service, children } = build((request, child) => {
      calls += 1;
      if (calls === 1) queueMicrotask(() => child.kill());
      else answers(request, child);
    });

    await expect(service.align(samples, ['hi'], never)).resolves.toBeNull();
    await expect(service.align(samples, ['hi'], never)).resolves.toEqual(WORDS);

    expect(children).toHaveLength(2);
  });

  it('answers null when a process cannot be started', async () => {
    const adapter = new HighlightAlignerProcessAdapter();
    vi.spyOn(adapter, 'isInstalled').mockReturnValue(true);
    vi.spyOn(adapter, 'spawn').mockImplementation(() => {
      throw new Error('spawn failed');
    });

    await expect(
      new HighlightWordAlignerService(adapter).align(samples, ['hi'], never),
    ).resolves.toBeNull();
  });

  it('rests after three failures in a row, then tries again', async () => {
    vi.useFakeTimers();
    let failing = true;
    const { service, children } = build((request, child) => {
      queueMicrotask(() =>
        child.answer({ id: request.id, failed: failing, words: failing ? null : WORDS }),
      );
    });
    for (let call = 0; call < 3; call += 1) {
      await expect(service.align(samples, ['hi'], never)).resolves.toBeNull();
    }
    const asked = children.flatMap((child) => child.sent).length;

    await expect(service.align(samples, ['hi'], never)).resolves.toBeNull();
    expect(children.flatMap((child) => child.sent)).toHaveLength(asked);

    failing = false;
    await vi.advanceTimersByTimeAsync(HIGHLIGHT_WORD_TIMING_REST_MS + 1);
    await expect(service.align(samples, ['hi'], never)).resolves.toEqual(WORDS);
  });

  it('ignores a reply that is not for this piece or is not a reply', async () => {
    const { service } = build((request, child) => {
      queueMicrotask(() => {
        child.answer('nonsense');
        child.answer({ id: request.id + 99, failed: false, words: [] });
        child.answer({ id: request.id, failed: false, words: WORDS });
      });
    });

    await expect(service.align(samples, ['hi'], never)).resolves.toEqual(WORDS);
  });

  it('stops waiting when the unit is cancelled, without counting a failure', async () => {
    const { service, children } = build(silent);
    const controller = new AbortController();
    const result = service.align(samples, ['hi'], controller.signal);
    await vi.waitFor(() => expect(children.at(0)?.sent).toHaveLength(1));

    controller.abort();

    await expect(result).resolves.toBeNull();
    expect(children.at(0)?.killed).toBe(true);
  });

  it('sends nothing for a piece whose time ran out in the queue', async () => {
    const { service, children } = build(answers);
    const controller = new AbortController();
    controller.abort();

    await expect(service.align(samples, ['hi'], controller.signal)).resolves.toBeNull();

    expect(children).toHaveLength(0);
  });

  it('ends an idle process, which frees the model, and kills it on shutdown', async () => {
    vi.useFakeTimers();
    const { service, children } = build(answers);
    await service.align(samples, ['hi'], never);

    await vi.advanceTimersByTimeAsync(HIGHLIGHT_WORD_TIMING_IDLE_MS + 1);
    expect(children.at(0)?.killed).toBe(true);

    await service.align(samples, ['hi'], never);
    service.onModuleDestroy();
    expect(children.at(1)?.killed).toBe(true);
  });
});
