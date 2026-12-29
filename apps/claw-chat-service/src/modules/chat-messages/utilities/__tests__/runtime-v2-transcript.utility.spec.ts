import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import type { RuntimeResultDto } from '../../dto/runtime-v2.dto';
import {
  buildRuntimeV2ToolResultRecord,
  fitRuntimeV2ToolResults,
} from '../runtime-v2-transcript.utility';

const LIMIT = chatSettingsRegistry.settings.agentToolResultMaxChars.default;

// The transcript copy of a tool result used to be shortened by slicing the
// SERIALISED document at the character bound. That cut wherever the bound
// landed — inside a file's `content` — and took the `hash` that followed with
// it. `patch` cannot write without that hash, so the next turn re-read the
// file, narrated, lost it again, and looped. Observed live, in the agent's own
// words: "The transcript is truncating the `content` field so I can't see the
// `hash` value." These tests pin the inversion: identity survives, payload goes.

const HASH = `sha256:${'9'.repeat(64)}`;

function readResult(content: string): RuntimeResultDto['result'] {
  return {
    status: 'succeeded',
    structured: {
      path: 'apps/claw-frontend/src/components/auth/reset-password-form.tsx',
      hash: HASH,
      byteLength: content.length,
      lineCount: 99,
      content,
    },
  } as unknown as RuntimeResultDto['result'];
}

describe('buildRuntimeV2ToolResultRecord', () => {
  it('leaves a result that already fits completely untouched', () => {
    const record = buildRuntimeV2ToolResultRecord(readResult('short'), LIMIT);

    expect(JSON.parse(record)).toEqual({
      status: 'succeeded',
      structured: {
        path: 'apps/claw-frontend/src/components/auth/reset-password-form.tsx',
        hash: HASH,
        byteLength: 5,
        lineCount: 99,
        content: 'short',
      },
      modelText: null,
      error: null,
    });
  });

  it('keeps an ordinary source read available to following turns', () => {
    const content = 'source-line\n'.repeat(60);
    const record = buildRuntimeV2ToolResultRecord(readResult(content), LIMIT);

    expect(JSON.parse(record).structured.content).toBe(content);
  });

  it('keeps the hash whole when the content is far over budget', () => {
    // The defect in one assertion: this is the field `patch` needs and the
    // field the old slice destroyed first.
    const record = buildRuntimeV2ToolResultRecord(readResult('x'.repeat(50_000)), LIMIT);

    expect(record).toContain(HASH);
    expect(JSON.parse(record).structured.hash).toBe(HASH);
  });

  it('still honours the character bound while keeping the hash', () => {
    const record = buildRuntimeV2ToolResultRecord(readResult('x'.repeat(50_000)), LIMIT);

    expect(record.length).toBeLessThanOrEqual(LIMIT);
  });

  it('spends the budget on the payload, not on the identity fields', () => {
    const record = buildRuntimeV2ToolResultRecord(readResult('x'.repeat(50_000)), LIMIT);
    const structured = JSON.parse(record).structured;

    expect(structured.path).toBe('apps/claw-frontend/src/components/auth/reset-password-form.tsx');
    expect(structured.byteLength).toBe(50_000);
    expect(structured.lineCount).toBe(99);
    expect(structured.content).toContain('truncated in transcript');
  });

  it('records how many entries a long listing dropped instead of cutting mid-array', () => {
    const listing = {
      status: 'succeeded',
      structured: {
        path: 'src',
        hash: HASH,
        entries: Array.from({ length: 4_000 }, (_, i) => `file-${String(i)}.ts`),
      },
    } as unknown as RuntimeResultDto['result'];

    const record = buildRuntimeV2ToolResultRecord(listing, LIMIT);

    expect(JSON.parse(record).structured.hash).toBe(HASH);
    expect(record).toContain('more omitted in transcript');
    expect(record.length).toBeLessThanOrEqual(LIMIT);
  });

  it('holds the bound even when the bulk is spread across many distinct keys', () => {
    // No single leaf is oversized here, so the clip steps cannot help and the
    // last-resort slice has to carry it. The bound is not allowed to leak.
    const wide = {
      status: 'succeeded',
      structured: Object.fromEntries(
        Array.from({ length: 300 }, (_, i) => [`key-${String(i)}`, `v${String(i)}`]),
      ),
    } as unknown as RuntimeResultDto['result'];

    expect(buildRuntimeV2ToolResultRecord(wide, LIMIT).length).toBeLessThanOrEqual(LIMIT);
  });
});

describe('head and tail', () => {
  it('keeps the start and the end of a long log, far more than 120 characters', () => {
    const log = `FIRST-LINE\n${'x'.repeat(60_000)}\nLAST-FAILURE`;
    const content = JSON.parse(buildRuntimeV2ToolResultRecord(readResult(log), LIMIT)).structured
      .content as string;

    expect(content.startsWith('FIRST-LINE')).toBe(true);
    expect(content.endsWith('LAST-FAILURE')).toBe(true);
    expect(content.length).toBeGreaterThan(LIMIT / 2);
  });
});

describe('fitRuntimeV2ToolResults', () => {
  function row(id: string, size: number, kind = 'tool-result'): ChatMessage {
    return {
      id,
      role: MessageRole.TOOL,
      content: buildRuntimeV2ToolResultRecord(readResult('y'.repeat(size)), LIMIT),
      metadata: { runtimeV2: { kind } },
    } as unknown as ChatMessage;
  }

  const rows = [row('old', 8_000), row('middle', 8_000), row('new', 8_000)];

  it('returns the same list when every result fits', () => {
    expect(fitRuntimeV2ToolResults(rows, 100_000)).toBe(rows);
  });

  it('keeps the newest whole and clips the older ones, hash intact', () => {
    const [old, middle, newest] = fitRuntimeV2ToolResults(rows, 12_000);

    expect(newest).toBe(rows[2]);
    expect(middle?.content.length).toBeLessThan(4_000);
    expect(middle?.content.length).toBeGreaterThan(1_000);
    expect(old?.content.length).toBeLessThan(1_000);
    expect(JSON.parse(old?.content ?? '').structured.hash).toBe(HASH);
  });

  it('keeps more for a larger window', () => {
    const size = (budget: number): number =>
      fitRuntimeV2ToolResults(rows, budget).reduce((sum, one) => sum + one.content.length, 0);

    expect(size(20_000)).toBeGreaterThan(size(4_000));
  });

  it('never touches tool requests or other messages', () => {
    const request = row('request', 8_000, 'tool-request');

    expect(fitRuntimeV2ToolResults([request], 0)[0]).toBe(request);
  });

  it('clips a stored record that is not valid JSON', () => {
    const broken = { ...row('broken', 10), content: `{"a":"${'z'.repeat(5_000)}` };

    expect(fitRuntimeV2ToolResults([broken], 1_000)[0]?.content.length).toBeLessThan(1_100);
  });
});
