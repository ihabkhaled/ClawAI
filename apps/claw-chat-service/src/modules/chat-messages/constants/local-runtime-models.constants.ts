// What each runtime on the operator's server reports as installed (service-token routes).
export const OLLAMA_INSTALLED_MODELS_PATH = '/api/v1/internal/ollama/installed-models';
// Frontier weights that finished downloading (READY); llama.cpp has no other "installed" notion.
export const LLAMACPP_INSTALLED_MODELS_PATH = '/api/v1/internal/llamacpp/loaded-snapshot';
