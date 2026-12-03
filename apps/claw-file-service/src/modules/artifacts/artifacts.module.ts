import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { ArtifactsController } from './controllers/artifacts.controller';
import { PublicArtifactsController } from './controllers/public-artifacts.controller';
import { PublishedArtifactsRepository } from './repositories/published-artifacts.repository';
import { ArtifactsService } from './services/artifacts.service';

/** F025 — hosted, read-only pages published from the coding agent. */
@Module({
  // FileSecurityManager: hosted text is scanned like every other byte path (ADR-262).
  imports: [FilesModule],
  controllers: [ArtifactsController, PublicArtifactsController],
  providers: [ArtifactsService, PublishedArtifactsRepository],
  // Account deletion (ADR-266) removes a user's pages.
  exports: [PublishedArtifactsRepository],
})
export class ArtifactsModule {}
