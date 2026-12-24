import { describe, expect, it } from 'vitest';

import { StoryboardKind } from '../enums/storyboard-kind.enum';
import { extractJsonObject } from '../utilities/extract-json.utility';
import { contextOf, parseStoryboard } from '../utilities/parse-storyboard.utility';
import { FILMED_REQUEST, filmedBoard, LIMITS, reply } from './support/director-fixtures';

const context = contextOf(FILMED_REQUEST, LIMITS);
const parse = (text: string) => parseStoryboard(StoryboardKind.FILMED, text, context);

describe('reading a filmed storyboard', () => {
  it('accepts a good one, also wrapped in talk and a fence', () => {
    const text = `Here you go:\n\`\`\`json\n${reply(filmedBoard())}\n\`\`\`\nEnjoy!`;
    expect(parse(text)).toMatchObject({ ok: true });
  });

  it('finds the object when a string holds braces', () => {
    const board = filmedBoard();
    board.shots[0]!.prompt = 'A sign says } and { in the street.';
    expect(extractJsonObject(`x ${reply(board)} y`)).toBe(reply(board));
  });

  it('refuses a shot shorter than 3 or longer than 15 seconds', () => {
    for (const seconds of [2, 16]) {
      const board = filmedBoard();
      board.shots[0]!.seconds = seconds;
      expect(parse(reply(board))).toMatchObject({ ok: false });
    }
  });

  it('refuses a total above the maximum, without cutting it', () => {
    const board = filmedBoard();
    board.shots = Array.from({ length: 5 }, (_, index) => ({
      ...board.shots[0]!,
      id: `s${index + 1}`,
      say: undefined,
      seconds: 14,
    }));
    const outcome = parse(reply(board));
    expect(outcome).toMatchObject({ ok: false });
    expect(JSON.stringify(outcome)).toContain('add up to 70 s');
  });

  it('refuses an unknown character, place and picture id', () => {
    const board = filmedBoard();
    board.shots[0]!.characterIds = ['bob'];
    board.shots[0]!.placeId = 'moon';
    board.shots[0]!.assetIds = ['someone-elses-file'];
    const outcome = parse(reply(board));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.issues.length).toBeGreaterThanOrEqual(3);
  });

  it('refuses a different shape, a wrong version and extra fields', () => {
    expect(parse(reply({ ...filmedBoard(), shape: '9:16' })).ok).toBe(false);
    expect(parse(reply({ ...filmedBoard(), version: 2 })).ok).toBe(false);
    expect(parse(reply({ ...filmedBoard(), command: 'ffmpeg -i x' })).ok).toBe(false);
  });

  it.each([
    'see https://evil.example/x.mp4',
    'open www.evil.example',
    'read C:\\Windows\\system32',
    'go to ../../etc/passwd',
    'run $(rm -rf /)',
    '<script>alert(1)</script>',
    'use `ls`',
    'hidden\u202Eevil',
  ])('refuses text with a link, path, tag or code: %s', (prompt) => {
    const board = filmedBoard();
    board.shots[0]!.prompt = prompt;
    expect(parse(reply(board)).ok).toBe(false);
  });

  it('refuses a voice line when no voice was asked and one that is too long to say', () => {
    const board = filmedBoard();
    expect(
      parseStoryboard(StoryboardKind.FILMED, reply(board), { ...context, voice: false }).ok,
    ).toBe(false);
    board.shots[0]!.say = 'x'.repeat(LIMITS.maxSayCharsPerSecond * 6 + 1);
    expect(parse(reply(board)).ok).toBe(false);
  });

  it('reports a refusal and not-JSON apart', () => {
    expect(parse('{"cannot":"unsafe"}')).toEqual({ ok: false, refused: true, issues: [] });
    expect(parse('sorry, no')).toMatchObject({ ok: false, refused: false });
    expect(parse('x'.repeat(LIMITS.maxReplyChars + 1))).toMatchObject({ ok: false });
  });

  it('refuses a duplicate id and too many shots', () => {
    const board = filmedBoard();
    board.shots[1]!.id = 's1';
    expect(parse(reply(board)).ok).toBe(false);
    const many = filmedBoard();
    many.shots = Array.from({ length: 9 }, (_, index) => ({
      ...many.shots[1]!,
      id: `s${index + 1}`,
      seconds: 3,
    }));
    expect(parse(reply(many)).ok).toBe(false);
  });
});
