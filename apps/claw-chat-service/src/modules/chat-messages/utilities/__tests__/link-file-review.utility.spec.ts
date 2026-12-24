import { describe, expect, it } from 'vitest';
import { LinkFileFormat } from '@claw/shared-types';

import { LinkFileTurnAction } from '../../../../common/enums';
import type { LinkFileSources } from '../../types/link-file-turn.types';
import { deliverableLink, fallbackLinkPlan, namedFormat } from '../link-file-planner.utility';
import { decideWriterFormat } from '../writer-format.utility';

const fromPrompt = (prompt: string) =>
  decideWriterFormat({ chosen: undefined, named: undefined, prompt, targetMaxWords: 5 });

describe('an everyday word after "in a" or "to" is not a file type', () => {
  it.each([
    'write me a list of what goes in a bin',
    'a guide on how to keep jam in a jar',
    'what goes into an ipa',
    'write the date in iso',
    'add the bonus to dmg for each sword',
    'sort the logs into tar and feathers stories',
  ])('%s is written, not refused', (prompt) => {
    expect(fromPrompt(prompt)).toMatchObject({ refused: false });
    expect(namedFormat(prompt)).toBeNull();
  });

  it.each([
    ['send me a .bin', 'bin'],
    ['package it as .jar', 'jar'],
    ['save it as png', 'png'],
    ['turn it into mp4', 'mp4'],
    ['give me this in epub', 'epub'],
  ])('%s is still refused as %s', (prompt, named) => {
    expect(fromPrompt(prompt)).toEqual({ refused: true, named });
  });

  it('still refuses an everyday-word type the planner named', () => {
    expect(
      decideWriterFormat({ chosen: undefined, named: 'jar', prompt: 'x', targetMaxWords: 5 }),
    ).toEqual({
      refused: true,
      named: 'jar',
    });
  });

  it('a bare everyday word is the type', () => {
    expect(namedFormat('jar')).toBe('jar');
  });
});

describe('with no planner answer, a writing request with a topic stays writing', () => {
  const earlier: LinkFileSources = { fileId: 'f1', fromEarlier: true };
  const attached: LinkFileSources = { fileId: 'f1', fromEarlier: false };
  const linked: LinkFileSources = { url: 'https://example.com/a', fromEarlier: false };
  const plan = (instruction: string, sources: LinkFileSources) =>
    fallbackLinkPlan({
      instruction,
      sources,
      isGenerationTurn: true,
      maxChars: 80,
      maxWords: 1,
    });

  it.each([
    ['write a pdf about cats', earlier],
    ['pdf about cats', earlier],
    ['make me a png of a cat', earlier],
    ['اكتب ملف pdf عن القطط', earlier],
    ['schreibe ein pdf über Katzen', earlier],
    ['écris un pdf sur les chats', earlier],
    ['напиши pdf про кошек', earlier],
    ['做一个关于猫的pdf', earlier],
    ['write a pdf about cats', attached],
    ['write a pdf about cats', linked],
  ])('%s', (instruction, sources) => {
    expect(plan(instruction, sources).action).toBe(LinkFileTurnAction.NONE);
  });

  it.each([
    ['pdf please', earlier, LinkFileFormat.PDF],
    ['png', earlier, LinkFileFormat.PNG],
    ['в pdf', linked, LinkFileFormat.PDF],
    ['give me this image as png', linked, LinkFileFormat.PNG],
    ['هات الصورة png', attached, LinkFileFormat.PNG],
    ['download', linked, LinkFileFormat.ORIGINAL],
  ])('%s is still delivered', (instruction, sources, format) => {
    expect(plan(instruction, sources)).toMatchObject({
      action: LinkFileTurnAction.DELIVER,
      format,
    });
  });
});

describe('a media platform is excluded on every subdomain', () => {
  it.each([
    'https://open.spotify.com/track/1',
    'https://music.youtube.com/watch?v=1',
    'https://vm.tiktok.com/abc/',
    'https://player.vimeo.com/video/1',
    'https://fb.watch/abc/',
    'https://www.youtube-nocookie.com/embed/1',
    'https://m.facebook.com/x',
    'https://youtube.com./watch?v=1',
  ])('%s', (url) => {
    expect(deliverableLink([url])).toBeUndefined();
  });

  it.each(['https://notyoutube.com/a.png', 'https://youtube.com.example.org/a.png'])(
    '%s is an ordinary link',
    (url) => {
      expect(deliverableLink([url])).toBe(url);
    },
  );
});

describe('planner down on an image-generation turn: the generation is not taken over', () => {
  const sources: LinkFileSources = { fileId: 'f1', fromEarlier: false };
  const action = (instruction: string, isMediaTurn: boolean) =>
    fallbackLinkPlan({
      instruction,
      sources,
      isGenerationTurn: true,
      isMediaTurn,
      maxChars: 80,
      maxWords: 1,
    }).action;

  it.each(['make it a watercolor, png', 'redraw as anime png', 'png please', 'ارسمها png'])(
    '%s stays a generation',
    (instruction) => {
      expect(action(instruction, true)).toBe(LinkFileTurnAction.NONE);
    },
  );

  it('still hands over a message that is only a type', () => {
    expect(action('png', true)).toBe(LinkFileTurnAction.DELIVER);
  });

  it('keeps converting on a file-generation turn', () => {
    expect(action('give me this image as png', false)).toBe(LinkFileTurnAction.DELIVER);
  });
});
