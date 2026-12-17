import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DEEP_RESEARCH_ERROR_KEYS } from '@/constants/deep-research-chat.constants';
import { deepResearchEn } from '@/lib/i18n/locales/deep-research/en';
import { deepResearchChatEn } from '@/lib/i18n/locales/deep-research-chat/en';
import { deepResearchJobsEn } from '@/lib/i18n/locales/deep-research-jobs/en';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';

/** A server file not in this checkout yet (its slice is not merged) reads as empty; once merged it counts. */
const sourceOf = (relative: string): string => {
  const path = fileURLToPath(new URL(relative, import.meta.url));
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
};

const RESEARCH = '../../../../claw-research-service/src/modules/deep-research';
const CHAT = '../../../../claw-chat-service/src/modules/chat-messages';

/** Codes the services use between themselves; they never reach the browser. */
const INTERNAL_ONLY: ReadonlySet<string> = new Set([
  'DEEP_RESEARCH_REQUEST_UNKNOWN',
  'DEEP_RESEARCH_REQUEST_RELEASED',
  // Still in the enum on main until slice dr-admission lands (it drops the monthly count refusal): delete then.
  'DEEP_RESEARCH_MONTHLY_JOBS_USED',
]);

function serverCodes(): string[] {
  const refusals = [
    ...sourceOf(`${RESEARCH}/enums/deep-job-refusal.enum.ts`).matchAll(/= '([A-Z_]+)'/g),
  ].map((match) => `DEEP_RESEARCH_${match[1] ?? ''}`);
  const literal = /'(DEEP_RESEARCH_[A-Z_]+)'/g;
  const research = [
    ...sourceOf(`${RESEARCH}/constants/deep-admission.constants.ts`).matchAll(literal),
    ...sourceOf(`${RESEARCH}/constants/deep-research.constants.ts`).matchAll(literal),
  ].map((match) => match[1] ?? '');
  const chat = [...sourceOf(`${CHAT}/constants/deep-research.constants.ts`).matchAll(literal)].map(
    (match) => match[1] ?? '',
  );
  return [...new Set([...refusals, ...research, ...chat])].filter(
    (code) => !INTERNAL_ONLY.has(code),
  );
}

const textOf = (key: string): string | undefined => {
  const [root, ...path] = key.split('.');
  const roots: Record<string, unknown> = {
    deepResearchJobs: deepResearchJobsEn,
    deepResearch: deepResearchEn,
    deepResearchChat: deepResearchChatEn,
  };
  let node: unknown = roots[root ?? ''];
  for (const part of path) {
    node = typeof node === 'object' && node !== null ? Reflect.get(node, part) : undefined;
  }
  return typeof node === 'string' ? node : undefined;
};

describe('Deep research error words', () => {
  const mapped = new Map<string, string>(DEEP_RESEARCH_ERROR_KEYS);

  it('has words for every code the server can send to the browser', () => {
    const missing = serverCodes().filter((code) => !mapped.has(code));
    expect(missing).toEqual([]);
  });

  it('points every code at a text that exists', () => {
    for (const [code, key] of mapped) {
      expect(textOf(key), code).toBeTruthy();
    }
  });

  it('never tells the user nothing was charged when the start is unconfirmed', () => {
    expect(textOf('deepResearchChat.errors.unavailable')).not.toMatch(/nothing was charged/i);
    expect(textOf('deepResearchChat.errors.unavailable')).toMatch(/never charged twice/);
  });

  it('turns a refusal into its words', () => {
    const words = resolveApiErrorMessage(
      { code: 'DEEP_RESEARCH_REQUEST_KEY_TAKEN' },
      (key: string) => textOf(key) ?? key,
      'fallback',
    );
    expect(words).toContain('already used');
  });
});
