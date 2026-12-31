import { CostClass } from '../../../generated/prisma';
import {
  type ModelCostSeedCacheWriteFill,
  type ModelCostSeedCorrection,
  type ModelCostSeedEntry,
} from '../types/model-cost-seed.types';

// The dated Grok 4.20 release both its variants are named after.
const XAI_420_RELEASE = 'grok-4.20-0309';

/**
 * Seed v20: production price corrections, each one an official public price read 2026-11-30.
 * The before/after table with a source URL per row is
 * docs/changes/2026-11-30-production-price-corrections.md; this file is exactly that table.
 *
 * A correction patches the base entry of the same provider and model. It supersedes only a
 * row that is still a SEED list price (never an administrator override, never a synced price)
 * and the superseding row never gets a lower cost class.
 */
export const MODEL_COST_CORRECTIONS_V20: readonly ModelCostSeedCorrection[] = Object.freeze([
  // https://ai.google.dev/gemini-api/docs/pricing
  {
    provider: 'GEMINI',
    modelKey: 'gemini-2.5-flash-lite',
    rates: { cachedAudioInputPerMillionMicroUsd: 30_000 },
  },
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-lite',
    rates: { cachedAudioInputPerMillionMicroUsd: 50_000 },
  },
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3-flash-preview',
    rates: { cachedAudioInputPerMillionMicroUsd: 100_000 },
  },
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-pro-preview',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 18_000_000,
      },
    },
  },
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-image',
    rates: { inputPerMillionMicroUsd: 500_000 },
  },
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-image-preview',
    rates: { inputPerMillionMicroUsd: 500_000 },
  },
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-flash-lite-image',
    rates: { inputPerMillionMicroUsd: 250_000 },
  },
  // https://developers.openai.com/api/docs/pricing (long context: over 272K input tokens)
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.4',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 5_000_000,
        cachedInputPerMillionMicroUsd: 500_000,
        outputPerMillionMicroUsd: 22_500_000,
      },
    },
  },
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.4-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 60_000_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 270_000_000,
      },
    },
  },
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.5',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 10_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 45_000_000,
      },
    },
  },
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.5-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 60_000_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 270_000_000,
      },
    },
  },
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.6-sol',
    rates: {
      cacheWritePerMillionMicroUsd: 6_250_000,
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 10_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 45_000_000,
      },
    },
  },
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.6-terra',
    rates: {
      cacheWritePerMillionMicroUsd: 2_500_000,
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 18_000_000,
      },
    },
  },
  {
    provider: 'OPENAI',
    modelKey: 'gpt-5.6-luna',
    rates: {
      cacheWritePerMillionMicroUsd: 250_000,
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 400_000,
        cachedInputPerMillionMicroUsd: 40_000,
        outputPerMillionMicroUsd: 1_800_000,
      },
    },
  },
  // https://docs.x.ai/docs/models (long context: over 200,000 tokens)
  {
    provider: 'GROK',
    modelKey: `${XAI_420_RELEASE}-non-reasoning`,
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 5_000_000,
      },
    },
  },
  {
    provider: 'GROK',
    modelKey: `${XAI_420_RELEASE}-reasoning`,
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 5_000_000,
      },
    },
  },
  {
    provider: 'GROK',
    modelKey: 'grok-4.20-multi-agent-0309',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 5_000_000,
      },
    },
  },
  {
    provider: 'GROK',
    modelKey: 'grok-4.3',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 5_000_000,
      },
    },
  },
  {
    provider: 'GROK',
    modelKey: 'grok-4.5',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 600_000,
        outputPerMillionMicroUsd: 12_000_000,
      },
    },
  },
  {
    provider: 'GROK',
    modelKey: 'grok-4.6',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 12_000_000,
      },
    },
  },
  {
    provider: 'GROK',
    modelKey: 'grok-4.7',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 12_000_000,
      },
    },
  },
  // Source: OpenRouter's public models API (`pricing`, and `pricing.overrides[].min_prompt_tokens` for the tier)
  {
    provider: 'OPENROUTER',
    modelKey: 'anthracite-org/magnum-v4-72b',
    rates: { cachedInputPerMillionMicroUsd: 2_500_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'anthropic/claude-sonnet-4.5',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 6_000_000,
        cachedInputPerMillionMicroUsd: 600_000,
        outputPerMillionMicroUsd: 22_500_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'bytedance-seed/seed-2.0-lite',
    rates: {
      longContext: {
        thresholdTokens: 128_000,
        inputPerMillionMicroUsd: 500_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 4_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'bytedance-seed/seed-2.0-mini',
    rates: {
      longContext: {
        thresholdTokens: 128_000,
        inputPerMillionMicroUsd: 200_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 800_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'deepseek/deepseek-chat-v3-0324',
    rates: { inputPerMillionMicroUsd: 250_000, outputPerMillionMicroUsd: 1_000_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'deepseek/deepseek-r1-0528',
    rates: { outputPerMillionMicroUsd: 2_180_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'deepseek/deepseek-v4-flash',
    rates: {
      inputPerMillionMicroUsd: 90_000,
      outputPerMillionMicroUsd: 180_000,
      cachedInputPerMillionMicroUsd: 18_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'deepseek/deepseek-v4-flash-0731',
    rates: {
      inputPerMillionMicroUsd: 45_600,
      outputPerMillionMicroUsd: 270_000,
      cachedInputPerMillionMicroUsd: 35_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'deepseek/deepseek-v4-pro',
    rates: {
      inputPerMillionMicroUsd: 789_370,
      outputPerMillionMicroUsd: 1_568_700,
      cachedInputPerMillionMicroUsd: 200_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'deepseek/deepseek-v4.1-flash',
    rates: {
      inputPerMillionMicroUsd: 51_000,
      outputPerMillionMicroUsd: 567_000,
      cachedInputPerMillionMicroUsd: 18_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-2.5-flash',
    rates: { audioInputPerMillionMicroUsd: 1_000_000, cachedAudioInputPerMillionMicroUsd: 100_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-2.5-flash-lite',
    rates: { audioInputPerMillionMicroUsd: 300_000, cachedAudioInputPerMillionMicroUsd: 30_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-2.5-pro',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 250_000,
        outputPerMillionMicroUsd: 15_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-2.5-pro-preview',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 250_000,
        outputPerMillionMicroUsd: 15_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3-flash-preview',
    rates: { audioInputPerMillionMicroUsd: 1_000_000, cachedAudioInputPerMillionMicroUsd: 100_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3-flash-preview:batch',
    rates: { audioInputPerMillionMicroUsd: 500_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-flash-lite',
    rates: { audioInputPerMillionMicroUsd: 500_000, cachedAudioInputPerMillionMicroUsd: 50_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-flash-lite-preview',
    rates: { audioInputPerMillionMicroUsd: 500_000, cachedAudioInputPerMillionMicroUsd: 50_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-flash-lite:batch',
    rates: { audioInputPerMillionMicroUsd: 250_000, cachedAudioInputPerMillionMicroUsd: 25_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-pro-preview',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 18_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-pro-preview-customtools',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 18_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.1-pro-preview:batch',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_000_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 9_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.5-flash',
    rates: { audioInputPerMillionMicroUsd: 3_000_000, cachedAudioInputPerMillionMicroUsd: 300_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemini-3.5-flash:batch',
    rates: { audioInputPerMillionMicroUsd: 1_500_000, cachedAudioInputPerMillionMicroUsd: 150_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemma-3-27b-it',
    rates: { outputPerMillionMicroUsd: 160_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemma-3-4b-it',
    rates: {
      inputPerMillionMicroUsd: 40_000,
      outputPerMillionMicroUsd: 50_000,
      cachedInputPerMillionMicroUsd: 20_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'google/gemma-4-26b-a4b-it',
    rates: {
      inputPerMillionMicroUsd: 90_000,
      outputPerMillionMicroUsd: 300_000,
      cachedInputPerMillionMicroUsd: 50_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'gryphe/mythomax-l2-13b',
    rates: {
      inputPerMillionMicroUsd: 300_000,
      outputPerMillionMicroUsd: 500_000,
      cachedInputPerMillionMicroUsd: 200_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'mancer/weaver',
    rates: {
      inputPerMillionMicroUsd: 300_000,
      outputPerMillionMicroUsd: 500_000,
      cachedInputPerMillionMicroUsd: 300_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'meta-llama/llama-3.1-70b-instruct',
    rates: { inputPerMillionMicroUsd: 720_000, outputPerMillionMicroUsd: 720_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'meta-llama/llama-3.3-70b-instruct',
    rates: {
      inputPerMillionMicroUsd: 590_000,
      outputPerMillionMicroUsd: 790_000,
      cachedInputPerMillionMicroUsd: 295_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'meta-llama/llama-4-maverick',
    rates: {
      inputPerMillionMicroUsd: 350_000,
      outputPerMillionMicroUsd: 1_000_000,
      cachedInputPerMillionMicroUsd: 170_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'minimax/minimax-m2.5',
    rates: { cachedInputPerMillionMicroUsd: 60_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'minimax/minimax-m2.7',
    rates: { inputPerMillionMicroUsd: 600_000, outputPerMillionMicroUsd: 1_800_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'moonshotai/kimi-k2.5',
    rates: { inputPerMillionMicroUsd: 600_000, outputPerMillionMicroUsd: 3_000_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'moonshotai/kimi-k2.7-code',
    rates: { inputPerMillionMicroUsd: 630_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'nvidia/nemotron-3-super-120b-a12b',
    rates: {
      inputPerMillionMicroUsd: 75_000,
      outputPerMillionMicroUsd: 400_000,
      cachedInputPerMillionMicroUsd: null,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'nvidia/nemotron-3-ultra-550b-a55b',
    rates: {
      inputPerMillionMicroUsd: 500_000,
      outputPerMillionMicroUsd: 2_150_000,
      cachedInputPerMillionMicroUsd: 100_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.4',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 5_000_000,
        cachedInputPerMillionMicroUsd: 500_000,
        outputPerMillionMicroUsd: 22_500_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.4-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 60_000_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 270_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.5',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 10_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 45_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.5-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 60_000_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 270_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-luna',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 400_000,
        cachedInputPerMillionMicroUsd: 40_000,
        outputPerMillionMicroUsd: 1_800_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-luna-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 400_000,
        cachedInputPerMillionMicroUsd: 40_000,
        outputPerMillionMicroUsd: 1_800_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-luna-pro:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 200_000,
        cachedInputPerMillionMicroUsd: 20_000,
        outputPerMillionMicroUsd: 900_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-luna:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 200_000,
        cachedInputPerMillionMicroUsd: 20_000,
        outputPerMillionMicroUsd: 900_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-sol',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 8_000_000,
        cachedInputPerMillionMicroUsd: 800_000,
        outputPerMillionMicroUsd: 30_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-sol-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 8_000_000,
        cachedInputPerMillionMicroUsd: 800_000,
        outputPerMillionMicroUsd: 30_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-sol-pro:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 15_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-sol:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 15_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-terra',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 18_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-terra-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 18_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-terra-pro:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 2_000_000,
        cachedInputPerMillionMicroUsd: 200_000,
        outputPerMillionMicroUsd: 9_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-5.6-terra:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 2_000_000,
        cachedInputPerMillionMicroUsd: 200_000,
        outputPerMillionMicroUsd: 9_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-luna',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 200_000,
        cachedInputPerMillionMicroUsd: 20_000,
        outputPerMillionMicroUsd: 750_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-luna-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 200_000,
        cachedInputPerMillionMicroUsd: 20_000,
        outputPerMillionMicroUsd: 750_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-luna-pro:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 100_000,
        cachedInputPerMillionMicroUsd: 10_000,
        outputPerMillionMicroUsd: 375_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-luna:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 100_000,
        cachedInputPerMillionMicroUsd: 10_000,
        outputPerMillionMicroUsd: 375_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-sol',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 15_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-sol-pro',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 15_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-sol-pro:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 2_000_000,
        cachedInputPerMillionMicroUsd: 200_000,
        outputPerMillionMicroUsd: 7_500_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-6-sol:batch',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 2_000_000,
        cachedInputPerMillionMicroUsd: 200_000,
        outputPerMillionMicroUsd: 7_500_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-audio',
    rates: { audioInputPerMillionMicroUsd: 32_000_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-oss-120b',
    rates: {
      inputPerMillionMicroUsd: 50_000,
      outputPerMillionMicroUsd: 250_000,
      cachedInputPerMillionMicroUsd: 50_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'openai/gpt-oss-20b',
    rates: {
      inputPerMillionMicroUsd: 75_000,
      outputPerMillionMicroUsd: 300_000,
      cachedInputPerMillionMicroUsd: 37_500,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen-plus',
    rates: {
      longContext: {
        thresholdTokens: 256_000,
        inputPerMillionMicroUsd: 780_000,
        cachedInputPerMillionMicroUsd: 156_000,
        outputPerMillionMicroUsd: 2_340_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3-235b-a22b-2507',
    rates: {
      inputPerMillionMicroUsd: 140_000,
      outputPerMillionMicroUsd: 800_000,
      cachedInputPerMillionMicroUsd: 50_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3-coder-flash',
    rates: {
      longContext: {
        thresholdTokens: 32_000,
        inputPerMillionMicroUsd: 325_000,
        cachedInputPerMillionMicroUsd: 65_000,
        outputPerMillionMicroUsd: 1_625_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3-next-80b-a3b-instruct',
    rates: { inputPerMillionMicroUsd: 100_000, cachedInputPerMillionMicroUsd: 70_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.5-9b',
    rates: {
      inputPerMillionMicroUsd: 85_000,
      outputPerMillionMicroUsd: 125_000,
      cachedInputPerMillionMicroUsd: 76_500,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.5-plus-02-15',
    rates: {
      longContext: {
        thresholdTokens: 256_000,
        inputPerMillionMicroUsd: 325_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 1_950_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.5-plus-20260420',
    rates: {
      longContext: {
        thresholdTokens: 256_000,
        inputPerMillionMicroUsd: 375_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 2_250_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.6-35b-a3b',
    rates: { outputPerMillionMicroUsd: 890_000, cachedInputPerMillionMicroUsd: 35_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.6-flash',
    rates: {
      longContext: {
        thresholdTokens: 256_000,
        inputPerMillionMicroUsd: 750_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 3_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.6-plus',
    rates: {
      longContext: {
        thresholdTokens: 256_000,
        inputPerMillionMicroUsd: 1_300_000,
        cachedInputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: 3_900_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.7-flash',
    rates: {
      longContext: {
        thresholdTokens: 32_000,
        inputPerMillionMicroUsd: 100_000,
        cachedInputPerMillionMicroUsd: 20_000,
        outputPerMillionMicroUsd: 400_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.7-plus',
    rates: {
      longContext: {
        thresholdTokens: 256_000,
        inputPerMillionMicroUsd: 960_000,
        cachedInputPerMillionMicroUsd: 192_000,
        outputPerMillionMicroUsd: 3_840_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'qwen/qwen3.8-27b',
    rates: {
      inputPerMillionMicroUsd: 60_000,
      outputPerMillionMicroUsd: 1_960_000,
      cachedInputPerMillionMicroUsd: 59_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'sakana/fugu-ultra',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 10_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 45_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'sakana/fugu-ultra-v2',
    rates: {
      longContext: {
        thresholdTokens: 272_000,
        inputPerMillionMicroUsd: 10_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 45_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'undi95/remm-slerp-l2-13b',
    rates: {
      inputPerMillionMicroUsd: 300_000,
      outputPerMillionMicroUsd: 500_000,
      cachedInputPerMillionMicroUsd: 200_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'x-ai/grok-4.20',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 5_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'x-ai/grok-4.3',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_500_000,
        cachedInputPerMillionMicroUsd: 400_000,
        outputPerMillionMicroUsd: 5_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'x-ai/grok-4.3:batch',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 2_000_000,
        cachedInputPerMillionMicroUsd: 320_000,
        outputPerMillionMicroUsd: 4_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'x-ai/grok-4.5',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 600_000,
        outputPerMillionMicroUsd: 12_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'x-ai/grok-4.6',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 12_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'x-ai/grok-4.7',
    rates: {
      longContext: {
        thresholdTokens: 200_000,
        inputPerMillionMicroUsd: 4_000_000,
        cachedInputPerMillionMicroUsd: 1_000_000,
        outputPerMillionMicroUsd: 12_000_000,
      },
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-4.5-air',
    rates: {
      inputPerMillionMicroUsd: 200_000,
      outputPerMillionMicroUsd: 1_100_000,
      cachedInputPerMillionMicroUsd: 30_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-4.6v',
    rates: { cachedInputPerMillionMicroUsd: 50_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-4.7',
    rates: {
      inputPerMillionMicroUsd: 400_000,
      outputPerMillionMicroUsd: 1_750_000,
      cachedInputPerMillionMicroUsd: 80_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-5.3',
    rates: {
      inputPerMillionMicroUsd: 69_900,
      outputPerMillionMicroUsd: 1_400_000,
      cachedInputPerMillionMicroUsd: 68_900,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-5.3-flash',
    rates: {
      inputPerMillionMicroUsd: 35_600,
      outputPerMillionMicroUsd: 81_500,
      cachedInputPerMillionMicroUsd: 30_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-5.3-flash:batch',
    rates: {
      inputPerMillionMicroUsd: 23_000,
      outputPerMillionMicroUsd: 68_000,
      cachedInputPerMillionMicroUsd: 9_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-5.3-flashx',
    rates: { cachedInputPerMillionMicroUsd: 75_000 },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-5.3-prime',
    rates: {
      inputPerMillionMicroUsd: 1_680_000,
      outputPerMillionMicroUsd: 5_280_000,
      cachedInputPerMillionMicroUsd: 336_000,
    },
  },
  {
    provider: 'OPENROUTER',
    modelKey: 'z-ai/glm-5.3:batch',
    rates: {
      inputPerMillionMicroUsd: 280_000,
      outputPerMillionMicroUsd: 1_249_000,
      cachedInputPerMillionMicroUsd: 61_000,
    },
  },
]);

/**
 * Official price, no row until now, so the model billed at its provider's dearest row. The
 * class is the stand-in row's own, so no plan gains or loses the model: only the price
 * changes. An administrator lowers a class in Admin, Model Prices.
 */
export const MODEL_COST_NEW_ENTRIES_V20: readonly ModelCostSeedEntry[] = Object.freeze([
  // https://ai.google.dev/gemini-api/docs/pricing
  {
    provider: 'GEMINI',
    modelKey: 'gemini-3.1-pro-preview-customtools',
    inputPerMillionMicroUsd: 2_000_000,
    outputPerMillionMicroUsd: 12_000_000,
    cachedInputPerMillionMicroUsd: 200_000,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: 12_000_000,
    costClass: CostClass.PREMIUM,
    longContext: {
      thresholdTokens: 200_000,
      inputPerMillionMicroUsd: 4_000_000,
      cachedInputPerMillionMicroUsd: 400_000,
      outputPerMillionMicroUsd: 18_000_000,
    },
    replacesFallbackRate: true,
  },
  // https://platform.claude.com/docs/en/about-claude/pricing
  {
    provider: 'ANTHROPIC',
    modelKey: 'claude-sonnet-5-5',
    inputPerMillionMicroUsd: 2_000_000,
    outputPerMillionMicroUsd: 10_000_000,
    cachedInputPerMillionMicroUsd: 100_000,
    cacheWritePerMillionMicroUsd: 2_500_000,
    reasoningPerMillionMicroUsd: 10_000_000,
    costClass: CostClass.ULTRA,
    replacesFallbackRate: true,
  },
  // https://platform.claude.com/docs/en/about-claude/pricing
  {
    provider: 'ANTHROPIC',
    modelKey: 'claude-haiku-5-5',
    inputPerMillionMicroUsd: 100_000,
    outputPerMillionMicroUsd: 500_000,
    cachedInputPerMillionMicroUsd: 10_000,
    cacheWritePerMillionMicroUsd: 125_000,
    reasoningPerMillionMicroUsd: 500_000,
    costClass: CostClass.ULTRA,
    longContext: {
      thresholdTokens: 100_000,
      inputPerMillionMicroUsd: 500_000,
      cachedInputPerMillionMicroUsd: 50_000,
      outputPerMillionMicroUsd: 2_500_000,
    },
    replacesFallbackRate: true,
  },
]);

/**
 * Seed v21: OpenAI bills a GPT-6 cache write at 1.25 times input, and these administrator-entered
 * rows carried no rate, so a write was billed at the input rate. The 30-minute write column of
 * https://developers.openai.com/api/docs/pricing, read 2026-12-10. The long-prompt write rate is
 * not stored: settlement steps this one up with the input rate.
 */
export const MODEL_COST_CACHE_WRITE_FILLS_V21: readonly ModelCostSeedCacheWriteFill[] =
  Object.freeze([
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6-astra',
      inputPerMillionMicroUsd: 10_000_000,
      cacheWritePerMillionMicroUsd: 12_500_000,
    },
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6-sol',
      inputPerMillionMicroUsd: 2_000_000,
      cacheWritePerMillionMicroUsd: 2_500_000,
    },
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6-luna',
      inputPerMillionMicroUsd: 100_000,
      cacheWritePerMillionMicroUsd: 125_000,
    },
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6.1-sol',
      inputPerMillionMicroUsd: 2_000_000,
      cacheWritePerMillionMicroUsd: 2_500_000,
    },
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6.1-terra',
      inputPerMillionMicroUsd: 1_000_000,
      cacheWritePerMillionMicroUsd: 1_250_000,
    },
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6.2-sol',
      inputPerMillionMicroUsd: 2_000_000,
      cacheWritePerMillionMicroUsd: 2_500_000,
    },
    {
      provider: 'OPENAI',
      modelKey: 'gpt-6.2-astra',
      inputPerMillionMicroUsd: 8_000_000,
      cacheWritePerMillionMicroUsd: 10_000_000,
    },
  ]);

// invariant(provider-limit): OpenAI's published long-prompt tier, seed data rather than a policy of ours.
const GPT6_ASTRA_LONG_TIER = Object.freeze({
  thresholdTokens: 272_000,
  inputPerMillionMicroUsd: 16_000_000,
  cachedInputPerMillionMicroUsd: 800_000,
  outputPerMillionMicroUsd: 60_000_000,
});

/**
 * Seed v25: three direct OpenAI rows entered by an administrator had no cache-write rate and no
 * long-prompt tier, so both were billed at the short input and output rates, and GPT-6.3 Astra
 * Healthcare was filed STANDARD beside an ULTRA twin at the same price. Standard tier of
 * https://developers.openai.com/api/docs/pricing, read 2026-12-30: $8 in, $0.40 cached, $10 write,
 * $40 out; above 272K input $16 / $0.80 / $60.
 */
export const MODEL_COST_ROW_FILLS_V25: readonly ModelCostSeedCacheWriteFill[] = Object.freeze(
  ['gpt-6.3-astra', 'gpt-6.3-astra-healthcare', 'gpt-6.2-astra-healthcare'].map((modelKey) => ({
    provider: 'OPENAI',
    modelKey,
    inputPerMillionMicroUsd: 8_000_000,
    cacheWritePerMillionMicroUsd: 10_000_000,
    longContext: GPT6_ASTRA_LONG_TIER,
    minimumCostClass: CostClass.ULTRA,
  })),
);
