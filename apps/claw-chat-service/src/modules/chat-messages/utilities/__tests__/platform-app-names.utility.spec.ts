import { describe, expect, it } from 'vitest';

import { GITHUB } from '../../__tests__/helpers/platform-fixtures.helper';
import type { PlatformCandidate } from '../../types/plugin-connect.types';
import { namesPlatform } from '../platform-first.utility';
import { mightNeedPlatform } from '../platform-need.utility';
import { namesPrivateWork } from '../private-work.utility';

const app = (slug: string, name: string): PlatformCandidate => ({ ...GITHUB, slug, name });

const ATLASSIAN = app('atlassian', 'Atlassian (Jira, Confluence, Bitbucket)');
const FIGMA = app('figma', 'Figma (remote)');
const LUCID = app('lucid', 'Lucid (Lucidchart, Lucidspark)');

const CHECKS = [mightNeedPlatform, namesPrivateWork, namesPlatform];

describe('a connected app with several products is named by each of them', () => {
  it.each([
    ['Use Jira: what is the summary of SCRUM-4?', ATLASSIAN],
    ['search confluence for the release plan', ATLASSIAN],
    ['list the Bitbucket pipelines', ATLASSIAN],
    ['list the Atlassian sites', ATLASSIAN],
    ['open the lucidchart board', LUCID],
    ['export the figma frame', FIGMA],
    ['استخدم Jira لعرض المهام', ATLASSIAN],
  ])('recognises %j', (text, connected) => {
    for (const check of CHECKS) expect(check(text, [connected])).toBe(true);
  });

  it.each([
    ['the ninjiras trained in silence', ATLASSIAN],
    ['a remote village in winter', FIGMA],
  ])('does not take %j for the app', (text, connected) => {
    for (const check of CHECKS) expect(check(text, [connected])).toBe(false);
  });
});
