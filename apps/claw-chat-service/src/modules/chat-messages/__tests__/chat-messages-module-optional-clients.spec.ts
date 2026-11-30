import { describe, expect, it } from 'vitest';

import moduleSource from '../chat-messages.module.ts?raw';
import serviceSource from '../services/chat-messages.service.ts?raw';

// Regression (2026-09-29): AttachmentInfoClient was injected into
// ChatMessagesService with @Optional() but never registered as a provider, so
// Nest always injected undefined and the attachment half of message.created,
// the research attachment digest and the image-attachment check were silently
// off. @Optional() hides a missing provider; this pins every optional client.
const optionalClientsOf = (source: string): string[] =>
  [...source.matchAll(/@Optional\(\)\s+private\s+readonly\s+\w+\?:\s+(\w+Client)\b/g)].map(
    (match) => match[1] ?? '',
  );

describe('ChatMessagesModule registers every @Optional() client', () => {
  const providerLines = new Set(moduleSource.split(/\r?\n/).map((line) => line.trim()));

  it('finds the optional clients the service injects', () => {
    expect(optionalClientsOf(serviceSource)).toContain('AttachmentInfoClient');
  });

  it.each(optionalClientsOf(serviceSource))('%s is a provider', (client) => {
    expect(providerLines.has(`${client},`)).toBe(true);
  });

  // The agent loop and the command service take it with @Optional(): unregistered, Stop on an
  // agent run would silently leave the model call running.
  it('registers the Runtime V2 Stop and the registry it broadcasts on', () => {
    expect(providerLines.has('RuntimeV2RunStopService,')).toBe(true);
    expect(providerLines.has('StreamCancellationService,')).toBe(true);
  });
});
