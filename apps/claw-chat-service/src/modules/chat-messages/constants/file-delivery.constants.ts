// Providers known to accept native image parts (image_url / inline_data /
// images: base64). Used as a heuristic classifier when the connector model's
// supportsVision flag is unavailable. NOT exhaustive — falls back to false.
//
// FALLBACK ONLY: this provider-level allow-list is used by file-delivery.utility
// when per-model `ModelMetadata.supportsVision` is not supplied by the caller.
// Per-model metadata is the authoritative source of truth and should be
// preferred whenever available — see file-delivery.utility#resolveSupportsVision.
export const VISION_CAPABLE_PROVIDERS = new Set([
  'OPENAI',
  'ANTHROPIC',
  'GEMINI',
  'AWS_BEDROCK',
  // Bedrock hosts Claude 3/3.5/3.7 + Nova Lite/Pro, all of which accept
  // OpenAI-compatible image_url parts when routed through the existing
  // OpenAI-compat passthrough. Per-model `supportsVision` from the connector
  // catalog is still preferred; this entry is the heuristic fallback only.
  'GROK',
  // Grok 2 Vision + Grok 4 family accept OpenAI-style image_url parts on
  // the same /v1/chat/completions endpoint. Text-only Grok models (grok-2,
  // grok-2-mini, grok-3) will be filtered by per-model `supportsVision` when
  // the connector catalog metadata is threaded through.
  'DEEPSEEK',
  // DeepSeek's vision models (deepseek-vl, deepseek-vl2) speak OpenAI-compat
  // image_url. deepseek-chat / deepseek-reasoner are text-only and will be
  // filtered by per-model `supportsVision` from the connector catalog.
  'LLAMACPP',
  'local-llamacpp',
  // OLLAMA / local-ollama only when running a multimodal local model; we let
  // the chat-execution layer's images[] path handle it and classify NATIVE.
  'OLLAMA',
  'local-ollama',
]);

// Mime-type prefixes/exact matches that are treated as text the LLM can
// understand when injected into the prompt. Anything else → OMITTED_UNSUPPORTED.
export const TEXT_LIKE_MIME_PREFIXES = ['text/'];
export const TEXT_LIKE_MIME_EXACT = new Set([
  'application/json',
  'application/xml',
  'application/csv',
  'application/x-yaml',
  'application/x-ndjson',
  'application/javascript',
  'application/typescript',
  'application/sql',
  'application/x-subrip',
  'application/x-ipynb+json',
]);

// Formats whose bytes are not text but which file-service extracts text FROM.
// They deliver as EXTRACTED_TEXT, not OMITTED_UNSUPPORTED — the platform can
// read them.
//
// These were classified OMITTED_UNSUPPORTED until 2026-09-12, which was accurate
// at the time: extraction was never wired, so the file genuinely did not reach
// the model. Rows written before that date mean "the platform could not deliver
// this", never "this format cannot be delivered". ADR-095.
export const EXTRACTABLE_DOCUMENT_MIME_EXACT = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // OpenDocument text is read by file-service since the file studio (2026-12-22).
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/rtf',
  'text/rtf',
  // A ZIP is delivered as the manifest file-service writes into its
  // extractedText — the file tree plus the members' text — since 2026-09-23.
  // Before that it genuinely reached the model as nothing.
  'application/zip',
  'application/x-zip-compressed',
  // Every other archive format, delivered the same way since batch A2 (ADR-114).
  // Mirrors file-service ARCHIVE_MIME_ACCEPTED_FORMATS; change both together.
  'application/x-7z-compressed',
  'application/vnd.rar',
  'application/x-rar-compressed',
  'application/x-rar',
  'application/x-tar',
  'application/x-gtar',
  'application/gzip',
  'application/x-gzip',
  'application/x-compressed-tar',
  'application/x-compressed',
  'application/x-bzip2',
  'application/x-bzip',
  'application/x-bzip-compressed-tar',
  'application/x-bzip2-compressed-tar',
  'application/x-xz',
  'application/x-xz-compressed-tar',
]);

export const IMAGE_MIME_PREFIX = 'image/';
