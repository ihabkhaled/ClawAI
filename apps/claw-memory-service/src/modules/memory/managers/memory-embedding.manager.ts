import { Injectable, Logger } from '@nestjs/common';
import { MEMORY_EMBED_MAX_IN_FLIGHT } from '../constants/memory-embedding.constants';
import { MemoryRepository } from '../repositories/memory.repository';
import { fetchEmbedding } from '../../embeddings/utilities/ollama-embeddings.utility';
import type {
  MemoryEmbeddingSearchResult,
  ScopedRetrievalFilter,
} from '../types/memory-embedding.types';

/**
 * Memory V2 (ADR-034) — wraps the existing nomic-embed-text Ollama call to
 * upsert + cosine-search memory embeddings. Embeds opportunistically: if the
 * model is unavailable, the catch path leaves embedding=NULL and the
 * retrieval layer falls back to lexical scoring.
 */
@Injectable()
export class MemoryEmbeddingManager {
  private readonly logger = new Logger(MemoryEmbeddingManager.name);

  private inFlight = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly memoryRepo: MemoryRepository) {}

  async embedOne(memoryId: string, content: string): Promise<boolean> {
    if (content.trim().length === 0) {
      return false;
    }
    await this.acquireSlot();
    try {
      this.logger.debug(`embedOne: memoryId=${memoryId} contentLen=${String(content.length)}`);
      const vector = await fetchEmbedding({ content: content.slice(0, 4096) });
      await this.memoryRepo.upsertEmbedding(memoryId, vector);
      this.logger.log(`embedOne: persisted vector for memoryId=${memoryId}`);
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`embedOne: failed (non-blocking) — memoryId=${memoryId} reason=${msg}`);
      return false;
    } finally {
      this.releaseSlot();
    }
  }

  /** At most MEMORY_EMBED_MAX_IN_FLIGHT embeds run at once; the rest queue in arrival order. */
  private async acquireSlot(): Promise<void> {
    if (this.inFlight < MEMORY_EMBED_MAX_IN_FLIGHT) {
      this.inFlight += 1;
      return;
    }
    // The slot is handed over by releaseSlot, which keeps inFlight unchanged.
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private releaseSlot(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.inFlight -= 1;
  }

  async search(
    filter: ScopedRetrievalFilter,
    query: string,
    topK: number,
  ): Promise<MemoryEmbeddingSearchResult[]> {
    if (query.trim().length === 0) {
      return [];
    }
    try {
      this.logger.debug(
        `search: userId=${filter.userId} topK=${String(topK)} queryLen=${String(query.length)}`,
      );
      const vector = await fetchEmbedding({ content: query.slice(0, 4096) });
      return await this.memoryRepo.cosineSearch(filter, vector, topK);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`search: failed (non-blocking) — reason=${msg}`);
      return [];
    }
  }
}
