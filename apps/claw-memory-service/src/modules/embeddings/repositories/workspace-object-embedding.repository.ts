import { Injectable } from '@nestjs/common';

import { sqlTextList } from '../../../common/utilities/sql-param.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { EmbeddingRow, SearchResultRow } from '../types/embeddings.types';

/**
 * Stream 30 — Prisma repository for `WorkspaceObjectEmbedding`.
 *
 * Vector operations use raw SQL: `vector` is a raw column type in the contract, so
 * the ORM has no codec or distance operator for it. Every input is a bound parameter.
 */
@Injectable()
export class WorkspaceObjectEmbeddingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(input: {
    workspaceObjectId: string;
    userId: string;
    provider: string;
    objectType: string;
    contentHash: string;
    contentSnippet: string;
    embedding: number[];
  }): Promise<void> {
    const vectorLiteral = this.toVectorLiteral(input.embedding);
    const plan = this.prisma.raw.sql`
      INSERT INTO "workspace_object_embeddings"
        ("id","workspace_object_id","user_id","provider","object_type","content_hash","content_snippet","embedding","created_at","updated_at")
      VALUES (gen_random_uuid()::text, ${input.workspaceObjectId}, ${input.userId}, ${input.provider},
        ${input.objectType}, ${input.contentHash}, ${input.contentSnippet}, ${vectorLiteral}::vector, NOW(), NOW())
      ON CONFLICT ("workspace_object_id", "content_hash")
        DO UPDATE SET
          "user_id" = EXCLUDED."user_id",
          "provider" = EXCLUDED."provider",
          "object_type" = EXCLUDED."object_type",
          "content_snippet" = EXCLUDED."content_snippet",
          "embedding" = EXCLUDED."embedding",
          "updated_at" = NOW()`
      .affectedCount()
      .build();
    await this.prisma.execute(plan);
  }

  async findExistingHash(
    workspaceObjectId: string,
    contentHash: string,
  ): Promise<EmbeddingRow | null> {
    return this.prisma.orm.public.WorkspaceObjectEmbedding.where({
      workspaceObjectId,
      contentHash,
    }).first();
  }

  async deleteByObjectId(workspaceObjectId: string): Promise<void> {
    await this.prisma.orm.public.WorkspaceObjectEmbedding.where({
      workspaceObjectId,
    }).deleteAndCount();
  }

  /**
   * Cosine-similarity search over a user's embeddings. `score` is
   * `1 - cosine_distance` so higher is more similar (range 0..1).
   */
  async cosineSearch(input: {
    userId: string;
    queryVector: number[];
    topK: number;
    providers?: string[];
  }): Promise<SearchResultRow[]> {
    const vectorLiteral = this.toVectorLiteral(input.queryVector);
    const columns = {
      workspaceObjectId: 'pg/text@1',
      provider: 'pg/text@1',
      objectType: 'pg/text@1',
      contentSnippet: 'pg/text@1',
      score: 'pg/float8@1',
    } as const;
    if (input.providers !== undefined && input.providers.length > 0) {
      const providers = sqlTextList(input.providers);
      const filtered = this.prisma.raw.sql`
        SELECT
          "workspace_object_id" as "workspaceObjectId",
          "provider",
          "object_type" as "objectType",
          "content_snippet" as "contentSnippet",
          1 - ("embedding" <=> ${vectorLiteral}::vector) as "score"
        FROM "workspace_object_embeddings"
        WHERE "user_id" = ${input.userId}
          AND "provider" = ANY(${providers})
        ORDER BY "embedding" <=> ${vectorLiteral}::vector
        LIMIT ${input.topK}`
        .returnsRow(columns)
        .build();
      return this.prisma.query(filtered);
    }
    const plan = this.prisma.raw.sql`
      SELECT
        "workspace_object_id" as "workspaceObjectId",
        "provider",
        "object_type" as "objectType",
        "content_snippet" as "contentSnippet",
        1 - ("embedding" <=> ${vectorLiteral}::vector) as "score"
      FROM "workspace_object_embeddings"
      WHERE "user_id" = ${input.userId}
      ORDER BY "embedding" <=> ${vectorLiteral}::vector
      LIMIT ${input.topK}`
      .returnsRow(columns)
      .build();
    return this.prisma.query(plan);
  }

  private toVectorLiteral(vector: number[]): string {
    // pgvector's text input format: '[0.1,0.2,0.3]'
    return `[${vector.map((n) => n.toString()).join(',')}]`;
  }
}
