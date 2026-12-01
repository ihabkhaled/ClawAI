import { HighlightModelApiStyle } from '@claw/shared-types';

import {
  CLAIM_MODEL_CATALOG_PREFIX,
  CLAIM_MODEL_GEMINI_CONNECTOR,
  CLAIM_MODEL_GEMINI_EFFORT_RULES,
  CLAIM_MODEL_GEMINI_OPENAI_SUFFIX,
  CLAIM_MODEL_NEVER_SENT_CODES,
  CLAIM_MODEL_OLLAMA_API_SUFFIX,
} from '../constants/claim-model.constants';
import {
  claimModelOllamaReplySchema,
  claimModelOpenAiReplySchema,
} from '../schemas/claim-model.schema';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import type {
  ClaimModelChoice,
  ClaimModelConnection,
  ClaimModelReply,
  ClaimModelRequest,
  ModelPrompt,
} from '../types/claim-model.types';

const withSuffix = (base: string, suffix: string): string => {
  const trimmed = trimTrailing(base, '/');
  return trimmed.endsWith(suffix) ? trimmed : `${trimmed}${suffix}`;
};

/** Cloud Ollama on its native `/api/chat`; Gemini on its OpenAI-compatible surface. */
export function claimModelRequestOf(
  choice: ClaimModelChoice,
  connection: ClaimModelConnection,
  prompt: ModelPrompt,
  maxOutputTokens: number,
): ClaimModelRequest {
  const messages = [
    { role: 'system', content: prompt.system },
    { role: 'user', content: prompt.user },
  ];
  if (choice.style === HighlightModelApiStyle.OLLAMA) {
    const base = withSuffix(connection.baseUrl, CLAIM_MODEL_OLLAMA_API_SUFFIX);
    return {
      base,
      url: `${base}/chat`,
      body: {
        model: choice.model,
        stream: false,
        think: false,
        format: 'json',
        options: { num_predict: maxOutputTokens, temperature: 0 },
        messages,
      },
    };
  }
  const gemini = choice.connector === CLAIM_MODEL_GEMINI_CONNECTOR;
  const base = gemini
    ? withSuffix(connection.baseUrl, CLAIM_MODEL_GEMINI_OPENAI_SUFFIX)
    : trimTrailing(connection.baseUrl, '/');
  const model = choice.model.startsWith(CLAIM_MODEL_CATALOG_PREFIX)
    ? choice.model.slice(CLAIM_MODEL_CATALOG_PREFIX.length)
    : choice.model;
  const effort = gemini
    ? CLAIM_MODEL_GEMINI_EFFORT_RULES.find((rule) => rule.pattern.test(model))?.effort
    : undefined;
  return {
    base,
    url: `${base}/chat/completions`,
    body: {
      model,
      stream: false,
      temperature: 0,
      max_tokens: maxOutputTokens,
      response_format: { type: 'json_object' },
      ...(effort === undefined ? {} : { reasoning_effort: effort }),
      messages,
    },
  };
}

/**
 * The reply text and the billed tokens. Hidden thinking is billed as output, so
 * the output count is the larger of the completion count and total minus prompt.
 */
export function claimModelReplyOf(body: unknown, ollama: boolean): ClaimModelReply {
  const unreadable = { content: null, inputTokens: null, outputTokens: null, sent: true };
  if (ollama) {
    const parsed = claimModelOllamaReplySchema.safeParse(body);
    return parsed.success
      ? {
          content: parsed.data.message.content,
          inputTokens: parsed.data.prompt_eval_count ?? null,
          outputTokens: parsed.data.eval_count ?? null,
          sent: true,
        }
      : unreadable;
  }
  const parsed = claimModelOpenAiReplySchema.safeParse(body);
  if (!parsed.success) {
    return unreadable;
  }
  const usage = parsed.data.usage;
  const prompt = usage?.prompt_tokens ?? null;
  const total = usage?.total_tokens;
  const hidden = total === undefined || prompt === null ? 0 : total - prompt;
  const completion = usage?.completion_tokens;
  return {
    content: parsed.data.choices[0]?.message?.content ?? null,
    inputTokens: prompt,
    outputTokens: completion === undefined ? null : Math.max(completion, hidden),
    sent: true,
  };
}

/** A connection that was never opened: nothing can have been billed. */
export function isRequestNeverSent(error: unknown): boolean {
  const cause =
    error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === 'string' && CLAIM_MODEL_NEVER_SENT_CODES.has(cause.code);
}
