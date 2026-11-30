import { LLAMACPP_PROVIDER, OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { CLOUD_FORWARDED_MODEL_TAG } from '../constants/local-only.constants';

/** The two runtimes on the operator's own server that a user picks from: local Ollama and llama.cpp. */
export function isLocalRuntimeProvider(provider: string): boolean {
  return provider === OLLAMA_PROVIDER || provider === LLAMACPP_PROVIDER;
}

/**
 * Whether the picked name is one of the installed names. Ollama's default tag may be left off (the picker sends
 * "llama3.2" for "llama3.2:latest"); nothing else is guessed. A `:cloud` / `-cloud` tag runs on ollama.com, so it
 * never counts as installed here.
 */
export function isInstalledSpelling(model: string, installed: ReadonlySet<string>): boolean {
  return CLOUD_FORWARDED_MODEL_TAG.test(model)
    ? false
    : installed.has(model) || (!model.includes(':') && installed.has(`${model}:latest`));
}
