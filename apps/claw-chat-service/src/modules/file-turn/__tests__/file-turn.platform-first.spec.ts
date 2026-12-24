import { FileAction } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { PlatformFirstManager } from '../../chat-messages/managers/platform-first.manager';
import type { PlatformNeedManager } from '../../chat-messages/managers/platform-need.manager';
import type { PlatformCandidate } from '../../chat-messages/types/plugin-connect.types';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { after, buildHarness, type Harness, reading } from './support/file-turn.harness';

/**
 * File work steps aside for a connected platform (the GitHub requests that went to the document maker). The
 * decision reads routing's own reading of the turn and the user's connected platforms: no model call of its own.
 */
const GITHUB: PlatformCandidate = {
  slug: 'github',
  name: 'GitHub',
  summary: 'Repositories',
  iconKey: 'github',
  category: 'DEVELOPER',
  authKind: 'OAUTH',
  connected: true,
  installId: 'install-1',
};

function platforms(connected: readonly PlatformCandidate[] = [GITHUB]) {
  const list = vi.fn(async (..._call: unknown[]) => connected);
  const manager = new PlatformFirstManager({ connected: list } as unknown as PlatformNeedManager);
  return { manager, list };
}

function steppedAside(outcome: FileTurnOutcome): boolean {
  return 'platformFirst' in outcome && outcome.platformFirst === true;
}

const GITHUB_TURN = {
  pluginCalls: [{ pluginSlug: 'github', toolName: 'create_branch', status: 'OK' }],
};

function afterGithubTurn(harness: Harness): void {
  harness.say(MessageRole.USER, 'Make a branch called feature-one and push a.txt and b.txt');
  harness.say(MessageRole.ASSISTANT, 'Done: branch feature-one has a.txt and b.txt.', GITHUB_TURN);
}

describe('file work steps aside for a connected platform', () => {
  it.each([
    [
      'a new file in a repository',
      'In clawai-throwaway-1224 add a file src/hello.js that prints hello, commit it to main.',
      reading({ action: FileAction.CREATE, outputFormats: ['js'] }),
    ],
    [
      'an edit with a commit',
      'Now edit that file so it prints hello from ClawAI, and commit.',
      reading({ action: FileAction.EDIT }),
    ],
    [
      'a delete on a branch',
      'Delete b.txt from the branch feature-one.',
      reading({ action: FileAction.DELETE_FILES }),
    ],
    [
      'a text file with a commit',
      'create notes.txt in the repo and commit it',
      reading({ action: FileAction.CREATE, outputFormats: ['txt'] }),
    ],
    [
      'Arabic: a new file in a repository',
      'أضف ملف src/hello.js في المستودع clawai-throwaway-1224 واعمل كوميت على main',
      reading({ action: FileAction.CREATE, outputFormats: ['js'], language: 'ar' }),
    ],
    [
      'Arabic: an edit with a commit',
      'عدّل الملف ده يطبع hello من ClawAI وكوميت',
      reading({ action: FileAction.EDIT, language: 'ar' }),
    ],
    [
      'Arabic: a delete on a branch',
      'احذف b.txt من الفرع feature-one',
      reading({ action: FileAction.DELETE_FILES, language: 'ar' }),
    ],
    [
      'Japanese: a commit',
      'src/hello.js を追加してコミットして',
      reading({ action: FileAction.CREATE, outputFormats: ['js'], language: 'ja' }),
    ],
    [
      'the platform named, in Spanish',
      'borra b.txt en GitHub',
      reading({ action: FileAction.DELETE_FILES, language: 'es' }),
    ],
  ])('hands %s to the platform tools', async (_name, content, intent) => {
    const harness = buildHarness([], { platformFirst: platforms().manager });

    expect(steppedAside(await harness.send(content, intent))).toBe(true);
  });

  it.each([
    ['Delete b.txt on feature-one.', 'en'],
    ['حذف b.txt', 'ar'],
    ['supprime b.txt', 'fr'],
  ])(
    'hands "%s" on, with no cue at all, after a turn that used the platform',
    async (text, language) => {
      const harness = buildHarness([], { platformFirst: platforms().manager });
      afterGithubTurn(harness);

      const outcome = await harness.send(
        text,
        reading({ action: FileAction.DELETE_FILES, language }),
      );

      expect(steppedAside(outcome)).toBe(true);
    },
  );

  it('asks the model nothing and the platform list at most once per turn', async () => {
    const { manager, list } = platforms();
    const harness = buildHarness([], { platformFirst: manager, planner: null });

    await harness.send('add a.txt and commit', reading({ outputFormats: ['txt'] }));

    expect(list).toHaveBeenCalledTimes(1);
    expect(harness.askPlanner).not.toHaveBeenCalled();
  });
});

describe("file work stays when it is the user's own document", () => {
  it.each([
    ['a PDF of this', 'make a PDF of this', reading({ outputFormats: ['pdf'] })],
    [
      'a PDF about the platform',
      'write me a PDF about GitHub and its repo workflow',
      reading({ outputFormats: ['pdf'] }),
    ],
    [
      'a text file about the platform',
      'write me a txt about GitHub',
      reading({ outputFormats: ['txt'] }),
    ],
    [
      'a document about commits, in Arabic',
      'اكتب لي ملف pdf عن الكوميت والفرع',
      reading({ outputFormats: ['pdf'], language: 'ar' }),
    ],
    ['a question of the model', 'what is a branch?', reading({ action: FileAction.ANSWER_ONLY })],
  ])('keeps %s', async (_name, content, intent) => {
    const harness = buildHarness([], { platformFirst: platforms().manager });
    afterGithubTurn(harness);

    expect(steppedAside(await harness.send(content, intent))).toBe(false);
  });

  it('keeps a conversion of an attached file, and does not even look at the platforms', async () => {
    const { manager, list } = platforms();
    const harness = after('report.pdf', { platformFirst: manager });

    const outcome = await harness.send(
      'convert the attached file to docx and commit',
      reading({ action: FileAction.CONVERT, outputFormats: ['docx'], sources: ['ATT1'] }),
      { fileIds: ['up-1'] },
    );

    expect(steppedAside(outcome)).toBe(false);
    expect(list).not.toHaveBeenCalled();
  });

  it('keeps an edit of a file that was made here', async () => {
    const harness = after('report.docx', { platformFirst: platforms().manager });

    const outcome = await harness.send(
      'edit that file',
      reading({ action: FileAction.EDIT, sources: ['FILE1'] }),
    );

    expect(steppedAside(outcome)).toBe(false);
  });

  it('keeps everything for a user with no connected platform', async () => {
    const harness = buildHarness([], { platformFirst: platforms([]).manager });

    const outcome = await harness.send(
      'add src/hello.js and commit it to main',
      reading({ action: FileAction.CREATE, outputFormats: ['js'] }),
    );

    expect(steppedAside(outcome)).toBe(false);
  });

  it('keeps file work when the platform list cannot be read', async () => {
    const list = vi.fn(async (..._call: unknown[]): Promise<PlatformCandidate[]> => {
      throw new Error('down');
    });
    const manager = new PlatformFirstManager({ connected: list } as unknown as PlatformNeedManager);
    const harness = buildHarness([], { platformFirst: manager });

    const outcome = await harness.send('add a.txt and commit', reading({ outputFormats: ['txt'] }));

    expect(steppedAside(outcome)).toBe(false);
  });
});

describe('a follow-up goes the way of the turn before it', () => {
  it('a document wish right after a platform turn is still a document', async () => {
    const harness = buildHarness([], { platformFirst: platforms().manager });
    afterGithubTurn(harness);

    const outcome = await harness.send(
      'now make a PDF of that',
      reading({ outputFormats: ['pdf'] }),
    );

    expect(steppedAside(outcome)).toBe(false);
  });

  it('a bare delete right after a document turn stays file work', async () => {
    const harness = buildHarness([], { platformFirst: platforms().manager });
    harness.say(MessageRole.USER, 'make me a PDF of my plan');
    harness.say(MessageRole.ASSISTANT, 'Here is your PDF.', { fileTurn: { done: true } });

    const outcome = await harness.send(
      'Delete b.txt',
      reading({ action: FileAction.DELETE_FILES }),
    );

    expect(steppedAside(outcome)).toBe(false);
  });

  it('a platform turn that used another platform does not count', async () => {
    const harness = buildHarness([], { platformFirst: platforms().manager });
    harness.say(MessageRole.USER, 'what is on my calendar?');
    harness.say(MessageRole.ASSISTANT, 'Nothing.', {
      pluginCalls: [{ pluginSlug: 'google-calendar', toolName: 'list_events', status: 'OK' }],
    });

    const outcome = await harness.send(
      'Delete b.txt',
      reading({ action: FileAction.DELETE_FILES }),
    );

    expect(steppedAside(outcome)).toBe(false);
  });
});

describe('every chat surface asks the same question (rule 59)', () => {
  it('Compare, Consensus and the labs do not claim a platform request as file work', async () => {
    const harness = buildHarness([], { platformFirst: platforms().manager });
    const send = (content: string, formats: string[]) =>
      harness.manager.claims({
        userId: 'user-1',
        threadId: 'thread-1',
        messages: [
          ...harness.rows,
          { id: 'draft', role: MessageRole.USER, content, metadata: null } as never,
        ],
        turnIntent: {
          kind: 'FILE',
          confidence: 0.9,
          source: 'MODEL',
          file: reading({ outputFormats: formats }),
        },
        isGenerationTurn: false,
        isMediaTurn: false,
      });

    await expect(send('add src/hello.js and commit it to main', ['js'])).resolves.toBe(false);
    await expect(send('make a PDF of my plan', ['pdf'])).resolves.toBe(true);
  });
});
