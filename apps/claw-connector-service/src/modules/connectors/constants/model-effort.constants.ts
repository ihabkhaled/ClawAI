import type { DocumentedEffortGroup } from '../types/model-effort.types';

/**
 * Reasoning-effort values for providers whose model list does not report them, from their public documentation
 * (read 2026-12-29, not probed live). Exact model ids only: a name that is not listed gets nothing sent. A wrong
 * row costs one retry without the field (chat-service), never a failed answer.
 */
// invariant(protocol): vendor-documented API values, not a tunable number.
export const DOCUMENTED_EFFORT_VALUES: Readonly<
  Partial<Record<string, readonly DocumentedEffortGroup[]>>
> = {
  OPENAI: [
    {
      models: ['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-5.1', 'o1', 'o3', 'o3-mini', 'o4-mini'],
      values: ['low', 'medium', 'high'],
    },
    {
      models: [
        'gpt-5.2',
        'gpt-5.4',
        'gpt-5.4-mini',
        'gpt-5.4-nano',
        'gpt-5.5',
        'gpt-5.6-sol',
        'gpt-5.6-terra',
        'gpt-5.6-luna',
        'gpt-6-sol',
        'gpt-6-luna',
      ],
      values: ['low', 'medium', 'high', 'xhigh'],
    },
    { models: ['gpt-5.4-pro', 'gpt-5.5-pro'], values: ['medium', 'high', 'xhigh'] },
  ],
  GEMINI: [
    {
      models: [
        'gemini-2.5-pro',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-3-flash-preview',
        'gemini-3.1-pro-preview',
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-3.6-flash',
        'gemini-3.8-flash',
        'gemini-4-argon',
      ],
      values: ['low', 'medium', 'high'],
    },
  ],
  GROK: [
    { models: ['grok-4.7', 'grok-4.6'], values: ['low', 'medium', 'high', 'xhigh'] },
    { models: ['grok-4.5'], values: ['low', 'medium', 'high'] },
    { models: ['grok-4.3'], values: ['low', 'medium'] },
    { models: ['grok-3-mini'], values: ['low', 'high'] },
  ],
  DEEPSEEK: [
    {
      models: ['deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v4.1-pro', 'deepseek-v4.1-flash'],
      values: ['low', 'high', 'max'],
    },
  ],
};
