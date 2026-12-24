import { FileAction } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { PlatformCandidate } from '../../types/plugin-connect.types';
import {
  documentWish,
  fileStepsAside,
  lastTurnUsedPlatform,
  namesPlatform,
  platformCue,
  textTurnIntent,
} from '../platform-first.utility';

const GITHUB = { slug: 'github', name: 'GitHub', connected: true } as PlatformCandidate;
const reading = (action: FileAction, outputFormats: string[]) => ({
  action,
  outputFormats,
  sources: [],
});

describe('documentWish', () => {
  it.each([
    [FileAction.CREATE, ['pdf'], 'DOCUMENT'],
    [FileAction.CONVERT, ['docx'], 'DOCUMENT'],
    [FileAction.CREATE, ['txt'], 'TEXT'],
    [FileAction.CREATE, ['md', 'html'], 'TEXT'],
    [FileAction.CREATE, ['js'], null],
    [FileAction.EDIT, ['pdf'], null],
    [FileAction.DELETE_FILES, ['txt'], null],
  ])('reads %s %j as %s', (action, formats, wish) => {
    expect(documentWish(reading(action, formats) as never)).toBe(wish);
  });
});

describe('platformCue', () => {
  it.each([
    ['commit it to main', null, true],
    ['push a.txt', 'TEXT', true],
    ['open an issue about it', null, true],
    ['open an issue about it', 'TEXT', false],
    ['write about github', null, false],
    ['a gift', null, false],
    ['اعمل كوميت', null, true],
    ['في المستودع', null, true],
    ['コミットして', null, true],
    ['hello', null, false],
  ])('%s with wish %s is %s', (text, wish, expected) => {
    expect(platformCue(text, wish as never)).toBe(expected);
  });
});

describe('namesPlatform and lastTurnUsedPlatform', () => {
  it('finds the platform name in any language', () => {
    expect(namesPlatform('احذف الملف من GitHub', [GITHUB])).toBe(true);
    expect(namesPlatform('delete it', [GITHUB])).toBe(false);
  });

  it('reads the latest answered turn only', () => {
    const used = { pluginCalls: [{ pluginSlug: 'github' }] };
    const rows = [
      { role: 'ASSISTANT', metadata: used },
      { role: 'USER', metadata: null },
      { role: 'ASSISTANT', metadata: null },
    ] as never;
    expect(lastTurnUsedPlatform(rows, [GITHUB])).toBe(false);
    expect(lastTurnUsedPlatform([rows[0]], [GITHUB])).toBe(true);
    expect(lastTurnUsedPlatform([rows[0]], [])).toBe(false);
  });
});

describe('fileStepsAside', () => {
  const base = {
    wish: null,
    hasConnected: true,
    ownSource: false,
    cue: false,
    named: false,
    continues: false,
  } as const;

  it.each([
    [{ ...base, cue: true }, true],
    [{ ...base, named: true }, true],
    [{ ...base, continues: true }, true],
    [base, false],
    [{ ...base, cue: true, hasConnected: false }, false],
    [{ ...base, cue: true, ownSource: true }, false],
    [{ ...base, cue: true, wish: 'DOCUMENT' }, false],
    [{ ...base, named: true, continues: true, wish: 'TEXT' }, false],
    [{ ...base, cue: true, wish: 'TEXT' }, true],
  ] as const)('%j is %s', (signals, expected) => {
    expect(fileStepsAside(signals as never)).toBe(expected);
  });
});

describe('textTurnIntent', () => {
  it('drops the file reading and the kind', () => {
    const intent = { kind: 'FILE', confidence: 0.9, source: 'MODEL', fileFormat: 'js' } as never;
    expect(textTurnIntent(intent)).toEqual({ kind: 'TEXT', confidence: 0.9, source: 'MODEL' });
  });
});
