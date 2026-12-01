// Heuristics for detecting whether an installed local Ollama model supports
// vision (multimodal input). Used only for a LOCAL runtime model that has no
// catalog row. A synced Ollama connector model does not use this list: its
// catalog row holds what Ollama's own `capabilities` list reports.
export const LOCAL_VISION_MODEL_PATTERNS: readonly RegExp[] = [
  /^llava/i,
  /^bakllava/i,
  /^moondream/i,
  /^minicpm-v/i,
  /^minicpm/i,
  /^cogvlm/i,
  /^llama3\.2-vision/i,
  /^llama-?3\.2-?vision/i,
  // Added 2026-09-25: families that take images in Ollama but carry no
  // "vision" in the name. gemma3:1b and gemma3n are text-only there.
  /^gemma3(?!n)(?!:1b)/i,
  /^qwen[0-9.]*-?vl/i,
  /^llama4/i,
  /^mistral-small3\.[12]/i,
  /vision/i,
  /multimodal/i,
];

export function isLocalVisionModel(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  return LOCAL_VISION_MODEL_PATTERNS.some((pattern) => pattern.test(lower));
}
