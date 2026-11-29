import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// 2026-11-29: every lab page shows the chat work log (rules/59: one pipeline for every chat surface).
// A page that forgets to read `narration` from its hook, or to hand it to the shell, silently shows
// no "Reading all N parts" or "writing part N" line, and no render test of the other labs notices.
// So this reads the nine pages and the nine controller hooks, the way the layout contract does.

const SRC = resolve(__dirname, '../../../..');
const LABS = [
  'best-of-n',
  'consensus',
  'cost-ensemble',
  'decompose',
  'escalation',
  'pipeline',
  'repair',
  'role-pack',
  'verify',
] as const;

const read = (path: string): string => readFileSync(resolve(SRC, path), 'utf8');

describe('every lab page shows the work log', () => {
  it.each(LABS)('%s page reads narration and hands it to the shell', (lab) => {
    const page = read(`app/(portal)/chat/${lab}/page.tsx`);
    expect(page).toMatch(/\bnarration,/u);
    expect(page).toContain('narration={narration}');
    expect(page).toContain('<OrchestrationPageShell');
  });

  it.each(LABS)('%s controller hook returns narration from its stream', (lab) => {
    const hook = read(`hooks/chat/use-${lab}-page.ts`);
    expect(hook).toMatch(/\bnarration\b/u);
    expect(hook).toMatch(
      /useOrchestrationStages|useBestOfNStream|useRolePackStages|useChatStream/u,
    );
  });

  it('the shell draws the one NarrationLog chat uses, open while the run is pending', () => {
    const shell = read('components/chat/orchestration/orchestration-page-shell.tsx');
    expect(shell).toContain("from '@/components/chat/narration-log'");
    expect(shell).toContain('<NarrationLog entries={narration ?? []} isLive={isPending} t={t} />');
  });
});
