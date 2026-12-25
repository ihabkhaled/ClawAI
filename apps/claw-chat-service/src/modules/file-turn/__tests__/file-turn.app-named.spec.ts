import { FileAction, type FileIntent } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { FileTurnOutcome } from '../types/file-turn.types';
import { after, buildHarness, reading } from './support/file-turn.harness';

/**
 * Twenty wordings with an app attached and no tool named. The first twelve were sent to claw-ai.co on
 * 2026-12-25; six of them were answered by the file maker. The readings are what that routing implies.
 */
const APP = (label: string) => ({
  metadata: { pluginRefs: [{ installId: '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10', label }] },
});
const IMAGEKIT = 'ImageKit DevTools';
const DRAWIO = 'draw.io (diagrams.net)';
const STRUCTURIZR = 'Structurizr';
const SQUARESPACE = 'Squarespace Domains';
const URL = 'https://ik.imagekit.io/demo/default-image.jpg';
const onLink = reading({ action: FileAction.EDIT, sources: ['LINK1'], outputFormats: ['jpg'] });
const png = reading({ outputFormats: ['png'] });
const answer = reading({ action: FileAction.ANSWER_ONLY });

type Case = [string, string, string, FileIntent];

const APP_WORK: Case[] = [
  ['resize with', IMAGEKIT, `resize this address with ImageKit: ${URL} to width 100`, onLink],
  ['using, a link', IMAGEKIT, `Using ImageKit, make ${URL} 200 pixels wide`, onLink],
  ['Arabic, a link', IMAGEKIT, `صغّر هذه الصورة باستخدام ImageKit إلى عرض 100: ${URL}`, onLink],
  ['a flowchart', DRAWIO, 'Draw a flowchart of a login with draw.io', png],
  ['Arabic diagram', DRAWIO, 'ارسم مخطط باستخدام draw.io لعملية تسجيل الدخول', png],
  ['use', DRAWIO, 'Use draw.io to make me an editable diagram: Apple then Banana', png],
  ['a PNG with', DRAWIO, 'Make a PNG diagram of a checkout flow using draw.io', png],
  ['export', STRUCTURIZR, 'Export this to Mermaid with Structurizr: workspace { }', answer],
  ['Arabic check', STRUCTURIZR, 'تحقق من هذا الملف باستخدام Structurizr: workspace { }', answer],
  ['a domain', SQUARESPACE, 'Find me a domain for a banana farm with Squarespace', answer],
  ['Arabic domain', SQUARESPACE, 'ابحث لي عن دومين لمزرعة موز باستخدام Squarespace', answer],
  ['names as text', SQUARESPACE, 'Using Squarespace, give me five bakery domains as text', answer],
];

const FILE_WORK: Case[] = [
  ['a plain PDF', DRAWIO, 'make me a PDF of my plan', reading({ outputFormats: ['pdf'] })],
  [
    'a PDF about the app',
    DRAWIO,
    'write me a PDF about draw.io',
    reading({ outputFormats: ['pdf'] }),
  ],
  ['Arabic PDF', DRAWIO, 'اعمل لي ملف pdf عن مخططات draw.io', reading({ outputFormats: ['pdf'] })],
  [
    'an Excel sheet',
    SQUARESPACE,
    'make an Excel sheet of bakery costs',
    reading({ outputFormats: ['xlsx'] }),
  ],
];

const BOTH: Case[] = [
  [
    'a PDF with the app',
    DRAWIO,
    'make me a PDF of this flow using draw.io',
    reading({ outputFormats: ['pdf'] }),
  ],
  [
    'a Word file with the app',
    SQUARESPACE,
    'using Squarespace, put five names in a Word document',
    reading({ outputFormats: ['docx'] }),
  ],
  ['told not to', DRAWIO, "don't use draw.io, just make a PNG of a cat", png],
  ['another app named', DRAWIO, 'make a PNG of a cat with Photoshop', png],
];

function steppedAside(outcome: FileTurnOutcome): boolean {
  return 'platformFirst' in outcome && outcome.platformFirst === true;
}

async function sent([, label, content, intent]: Case): Promise<boolean> {
  return steppedAside(await buildHarness([]).send(content, intent, APP(label)));
}

describe('an attached app named with "with/using", no tool named', () => {
  it.each(APP_WORK)('goes to the app: %s', async (...one) => {
    await expect(sent(one)).resolves.toBe(true);
  });

  it.each([...FILE_WORK, ...BOTH])('stays file work: %s', async (...one) => {
    await expect(sent(one)).resolves.toBe(false);
  });

  it('stays file work for an attached file', async () => {
    const harness = after('plan.docx');

    const outcome = await harness.send(
      'turn the attached file into a diagram with draw.io',
      reading({ action: FileAction.CONVERT, outputFormats: ['png'], sources: ['ATT1'] }),
      { fileIds: ['up-1'], ...APP(DRAWIO) },
    );

    expect(steppedAside(outcome)).toBe(false);
  });

  it('stays file work with no app attached', async () => {
    const outcome = await buildHarness([]).send('draw a flowchart with draw.io', png);

    expect(steppedAside(outcome)).toBe(false);
  });
});
