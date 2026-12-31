/** Where the notes of a run's oversized attachments are kept, on its first user message. */
export const RUNTIME_V2_FILE_NOTES_KEY = 'runtimeFileNotes';

// invariant(security): an agent run opens only a link written with its scheme. A bare domain is not read, because
// the client marks the conversation by the same rule and a file name must never count as a link.
export const RUNTIME_V2_TYPED_LINK_PATTERN = /https?:\/\//iu;
