// Captured on 2026-12-01 from the two real transports, then trimmed (no licence, template or
// tensor list). The model names and capability lists are public.
// - ollama.com 2026-12: `/api/tags` entries AND `/api/show` carry `capabilities`.
// - local Ollama 0.20.2: only `/api/show` carries `capabilities`; its `/api/tags` has none.

export const OLLAMA_CLOUD_TAG_GEMMA4 = {
  name: 'gemma4:31b',
  model: 'gemma4:31b',
  modified_at: '2026-04-02T09:00:00-08:00',
  size: 62_546_177_752,
  digest: '221b330d11a8',
  details: {
    parent_model: '',
    format: '',
    family: '',
    families: null,
    parameter_size: '',
    quantization_level: '',
  },
  capabilities: ['completion', 'thinking', 'tools', 'vision'],
};

export const OLLAMA_CLOUD_TAG_GPT_OSS = {
  name: 'gpt-oss:120b',
  model: 'gpt-oss:120b',
  modified_at: '2025-08-05T00:00:00Z',
  size: 65_290_180_781,
  digest: 'd98fe6ba01e6',
  details: {
    parent_model: '',
    format: '',
    family: '',
    families: null,
    parameter_size: '',
    quantization_level: '',
  },
  capabilities: ['completion', 'tools', 'thinking'],
};

export const OLLAMA_LOCAL_TAG_GEMMA3 = {
  name: 'gemma3:27b',
  model: 'gemma3:27b',
  modified_at: '2026-04-24T10:51:36.871203631Z',
  size: 17_396_936_941,
  digest: 'a418f5838eaf7fe2cfe0a3046c8384b68ba43a4435542c942f9db00a5f342203',
  details: {
    parent_model: '',
    format: 'gguf',
    family: 'gemma3',
    families: ['gemma3'],
    parameter_size: '27.4B',
    quantization_level: 'Q4_K_M',
  },
};

export const OLLAMA_LOCAL_TAG_QWEN3 = {
  name: 'qwen3:14b',
  model: 'qwen3:14b',
  modified_at: '2026-04-24T10:34:36.301308329Z',
  size: 9_276_198_565,
  digest: 'bdbd181c33f2ed1b31c972991882db3cf4d192569092138a7d29e973cd9debe8',
  details: {
    parent_model: '',
    format: 'gguf',
    family: 'qwen3',
    families: ['qwen3'],
    parameter_size: '14.8B',
    quantization_level: 'Q4_K_M',
  },
};

export const OLLAMA_LOCAL_SHOW_GEMMA3 = {
  capabilities: ['completion', 'vision'],
  model_info: { 'general.architecture': 'gemma3', 'gemma3.context_length': 131_072 },
  details: OLLAMA_LOCAL_TAG_GEMMA3.details,
};

export const OLLAMA_LOCAL_SHOW_QWEN3 = {
  capabilities: ['completion', 'tools', 'thinking'],
  model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 40_960 },
  details: OLLAMA_LOCAL_TAG_QWEN3.details,
};
