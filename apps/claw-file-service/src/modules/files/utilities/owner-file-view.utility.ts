/**
 * Removes the stored bytes (`content`, base64 of the whole file) and the extracted text from a row
 * before it goes to the owner's browser. Production 2026-11-29: the list answered 41-113 MB and the
 * phone gave up with "Could not load your files". Bytes come from `/files/download/:id`; the text
 * reaches models only through the internal routes.
 */
export function toOwnerFileView<T extends object>(row: T): Omit<T, 'content' | 'extractedText'> {
  const view: T & { content?: unknown; extractedText?: unknown } = { ...row };
  delete view.content;
  delete view.extractedText;
  return view;
}
