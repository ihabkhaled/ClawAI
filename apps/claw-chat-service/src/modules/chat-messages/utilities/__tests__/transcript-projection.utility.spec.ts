import { describe, expect, it } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { projectTranscriptMessage } from '../transcript-projection.utility';

function buildMessage(overrides: Partial<ChatMessage>): ChatMessage {
  return {
    id: 'msg-1',
    threadId: 'thread-1',
    role: MessageRole.USER,
    content: 'composed prompt',
    metadata: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as ChatMessage;
}

describe('projectTranscriptMessage', () => {
  it('gives a run user message the typed words', () => {
    const message = buildMessage({
      content: 'system context\n\nuser: hello there',
      metadata: { runtimeV2: { turnId: 'turn-1' }, clientIntent: 'hello there' },
    });

    const projected = projectTranscriptMessage(message);

    expect(projected.content).toBe('hello there');
  });

  it('leaves a web user message with clientIntent but no runtimeV2 unchanged', () => {
    const message = buildMessage({
      content: 'composed prompt',
      metadata: { clientIntent: 'hello there' },
    });

    expect(projectTranscriptMessage(message)).toBe(message);
  });

  it('leaves a 20000 character clientIntent unchanged', () => {
    const longIntent = 'a'.repeat(20000);
    const message = buildMessage({
      content: 'composed prompt',
      metadata: { runtimeV2: { turnId: 'turn-1' }, clientIntent: longIntent },
    });

    expect(projectTranscriptMessage(message)).toBe(message);
  });

  it('hides a TOOL run row and keeps other metadata', () => {
    const message = buildMessage({
      role: MessageRole.TOOL,
      content: 'tool output',
      metadata: { runtimeV2: { turnId: 'turn-1' }, toolName: 'search' },
    });

    const projected = projectTranscriptMessage(message);

    expect(projected.metadata).toEqual({
      runtimeV2: { turnId: 'turn-1' },
      toolName: 'search',
      transcriptHidden: true,
    });
    expect(projected.content).toBe('tool output');
  });

  it('leaves a TOOL row without runtimeV2 unchanged', () => {
    const message = buildMessage({
      role: MessageRole.TOOL,
      content: 'tool output',
      metadata: { toolName: 'search' },
    });

    expect(projectTranscriptMessage(message)).toBe(message);
  });

  it('leaves a message with null metadata unchanged', () => {
    const message = buildMessage({ metadata: null });

    expect(projectTranscriptMessage(message)).toBe(message);
  });

  it('never mutates its input', () => {
    const metadata = { runtimeV2: { turnId: 'turn-1' }, clientIntent: 'hello there' };
    const message = buildMessage({ content: 'composed prompt', metadata });
    const before = JSON.parse(JSON.stringify(message)) as unknown;

    projectTranscriptMessage(message);

    expect(message.content).toBe('composed prompt');
    expect(message.metadata).toEqual(metadata);
    expect(JSON.parse(JSON.stringify(message)) as unknown).toEqual(before);
  });
});
