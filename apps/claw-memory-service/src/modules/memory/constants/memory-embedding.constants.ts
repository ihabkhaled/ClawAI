/**
 * Most Ollama embedding calls memory-service has in flight at once. `embedOne` is
 * fire-and-forget after every memory create, so an import of 1,000 rows used to start 1,000
 * calls together; the rest wait their turn here. Embedding is best effort and a row simply
 * has no vector until its turn comes.
 */
export const MEMORY_EMBED_MAX_IN_FLIGHT = 4;
