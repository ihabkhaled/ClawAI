import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkspaceObjectEmbeddingRepository } from '../../repositories/workspace-object-embedding.repository';
import * as embeddings from '../../utilities/ollama-embeddings.utility';
import { AppConfig, type AppConfigType } from '../../../../app/config/app.config';
import { EmbeddingsService } from '../embeddings.service';

describe('EmbeddingsService', () => {
  const repo = { findExistingHash: vi.fn(), upsert: vi.fn(), cosineSearch: vi.fn() };
  const service = new EmbeddingsService(repo as unknown as WorkspaceObjectEmbeddingRepository);
  const input = {
    workspaceObjectId: 'o',
    userId: 'u',
    provider: 'jira',
    objectType: 'issue',
    content: 'text',
  };

  afterEach(() => vi.restoreAllMocks());

  it('embeds and stores new content, and skips content it already has', async () => {
    const fetch = vi.spyOn(embeddings, 'fetchEmbedding').mockResolvedValue([1, 0]);
    repo.findExistingHash.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'e' });

    expect(await service.upsert(input)).toEqual({ created: true });
    expect(repo.upsert).toHaveBeenCalledWith({
      workspaceObjectId: 'o',
      userId: 'u',
      provider: 'jira',
      objectType: 'issue',
      contentHash: embeddings.hashContent('text'),
      contentSnippet: 'text',
      embedding: [1, 0],
    });
    expect(await service.upsert(input)).toEqual({ created: false });
    expect(fetch).toHaveBeenCalledOnce();
    expect(repo.upsert).toHaveBeenCalledOnce();
  });

  it('caps the asked result count and maps each hit', async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({ SEARCH_TOP_K: 5 } as AppConfigType);
    vi.spyOn(embeddings, 'fetchEmbedding').mockResolvedValue([1]);
    const hit = {
      workspaceObjectId: 'o',
      provider: 'jira',
      objectType: 'issue',
      contentSnippet: 's',
      score: 0.5,
    };
    repo.cosineSearch.mockResolvedValue([hit]);

    expect((await service.search({ userId: 'u', query: 'q', topK: 99 })).hits).toMatchObject([hit]);
    expect(repo.cosineSearch).toHaveBeenCalledWith({
      userId: 'u',
      queryVector: [1],
      topK: 5,
      providers: undefined,
    });
  });
});
