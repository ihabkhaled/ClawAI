import { FileAction } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import type { PluginInvokePort } from '../../chat-messages/clients/plugin-invoke.port';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { after, buildHarness, reading } from './support/file-turn.harness';

/**
 * A message that names a tool of an app attached to it belongs to that app. Live, 2026-12-25: "use
 * create_diagram ... give me the edit link" and "use transformation_builder ... <url>" went to the file maker.
 */
const TOOLS = ['create_diagram', 'transformation_builder', 'export_mermaid', 'validate', 'exec'];
const ATTACHED = {
  pluginRefs: [{ installId: '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10', label: 'Diagrams' }],
};

function plugins(names: readonly string[] = TOOLS) {
  const resolve = vi.fn(async (..._call: unknown[]) => ({
    tools: names.map((toolName) => ({ toolName })),
  }));
  return { port: { resolve } as unknown as PluginInvokePort, resolve };
}

function steppedAside(outcome: FileTurnOutcome): boolean {
  return 'platformFirst' in outcome && outcome.platformFirst === true;
}

describe('a named tool of an attached app keeps the turn', () => {
  it.each([
    [
      'a diagram with a link to give back',
      'Use the draw.io tool create_diagram with flowchart LR; A-->B . Then give me the edit link.',
      reading({ outputFormats: ['html'] }),
    ],
    [
      'a tool given a web address',
      'Use transformation_builder: resize to width 100 https://ik.imagekit.io/demo/a.jpg',
      reading({ action: FileAction.EDIT, sources: ['LINK1'] }),
    ],
    [
      'the name the vendor writes with a hyphen',
      'call export-mermaid on this workspace.',
      reading({ outputFormats: ['md'] }),
    ],
    [
      'an image wish the reading guessed, no format in the words',
      'Run create_diagram for a login flow',
      reading({ outputFormats: ['png'] }),
    ],
    ['no reading at all', 'use create_diagram, see draw.io', null],
  ])('%s', async (_name, content, intent) => {
    const harness = buildHarness([], { plugins: plugins().port });

    const outcome = await harness.send(content, intent, { metadata: ATTACHED });

    expect(steppedAside(outcome)).toBe(true);
    expect(harness.generate).not.toHaveBeenCalled();
    expect(harness.transform).not.toHaveBeenCalled();
  });

  it('asks plugin-service for the attached apps of this user only', async () => {
    const { port, resolve } = plugins();
    const harness = buildHarness([], { plugins: port });

    await harness.send('run create_diagram', reading({}), { metadata: ATTACHED });

    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ userId: expect.any(String), refs: ATTACHED.pluginRefs }),
    );
  });
});

describe('near misses stay file work', () => {
  it.each([
    ['a plain PDF', 'make me a PDF', reading({ outputFormats: ['pdf'] })],
    [
      'a PDF that talks about diagrams',
      'make me a PDF about how to create a diagram',
      reading({ outputFormats: ['pdf'] }),
    ],
    [
      'an everyday word that is also a tool',
      'validate my numbers and put them in a PDF',
      reading({ outputFormats: ['pdf'] }),
    ],
    [
      'a PDF about the tool itself',
      'write me a PDF about create_diagram',
      reading({ outputFormats: ['pdf'] }),
    ],
    [
      'a file whose name holds the tool name',
      'make a txt copy of create_diagram.py',
      reading({ outputFormats: ['txt'] }),
    ],
    [
      'a longer word around the tool name',
      'make a txt about my_create_diagram_notes',
      reading({ outputFormats: ['txt'] }),
    ],
  ])('%s', async (_name, content, intent) => {
    const harness = buildHarness([], { plugins: plugins().port });

    const outcome = await harness.send(content, intent, { metadata: ATTACHED });

    expect(steppedAside(outcome)).toBe(false);
  });

  it('a conversion of an attached file stays file work', async () => {
    const harness = after('report.pdf', { plugins: plugins().port });

    const outcome = await harness.send(
      'convert the attached file to docx',
      reading({ action: FileAction.CONVERT, outputFormats: ['docx'], sources: ['ATT1'] }),
      { fileIds: ['up-1'], metadata: ATTACHED },
    );

    expect(steppedAside(outcome)).toBe(false);
  });

  it('with no app attached, asks nothing and stays file work', async () => {
    const { port, resolve } = plugins();
    const harness = buildHarness([], { plugins: port });

    const outcome = await harness.send('run create_diagram', reading({ outputFormats: ['txt'] }));

    expect(steppedAside(outcome)).toBe(false);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('a message with no tool-like word asks plugin-service nothing', async () => {
    const { port, resolve } = plugins();
    const harness = buildHarness([], { plugins: port });

    await harness.send('make me a PDF', reading({ outputFormats: ['pdf'] }), {
      metadata: ATTACHED,
    });

    expect(resolve).not.toHaveBeenCalled();
  });

  it('keeps file work when plugin-service does not answer', async () => {
    const resolve = vi.fn(async (..._call: unknown[]) => {
      throw new Error('down');
    });
    const harness = buildHarness([], { plugins: { resolve } as unknown as PluginInvokePort });

    const outcome = await harness.send('run create_diagram', reading({ outputFormats: ['txt'] }), {
      metadata: ATTACHED,
    });

    expect(steppedAside(outcome)).toBe(false);
  });
});
