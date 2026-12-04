/**
 * Native `generateContent` for one model under an API base. The connector catalog spells a Gemini id
 * `models/<name>`; keeping that prefix built `/models/models%2F<name>`, which Google answers with
 * "unexpected model name format".
 */
export function geminiGenerateContentUrl(base: string, model: string): string {
  return `${base}/models/${encodeURIComponent(model.replace(/^models\//u, ''))}:generateContent`;
}
