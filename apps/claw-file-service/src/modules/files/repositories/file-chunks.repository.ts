import { Injectable } from '@nestjs/common';
import { type FileChunk } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ChunkData } from '../types/files.types';

@Injectable()
export class FileChunksRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createMany(chunks: ChunkData[]): Promise<number> {
    // An insert of no rows is refused.
    if (chunks.length === 0) {
      return 0;
    }
    const result = await this.prisma.orm.public.FileChunk.createAndCount(chunks);
    return result;
  }

  async findByFileId(fileId: string): Promise<FileChunk[]> {
    return this.prisma.orm.public.FileChunk.where({ fileId })
      .orderBy((chunk) => chunk.chunkIndex.asc())
      .all();
  }

  async deleteByFileId(fileId: string): Promise<number> {
    const result = await this.prisma.orm.public.FileChunk.where({ fileId }).deleteAndCount();
    return result;
  }
}
