// The Prisma 8 project file: `prisma contract emit` writes the typed contract the client reads,
// `prisma migration plan` writes a migration from it, `prisma db migrate` applies migrations.
// Only the `db` commands need the connection, so emitting in CI or an image build works without it.
// `prisma/config` re-exports this helper, but a production image does not carry the `prisma` package.
import { definePrismaConfig } from '@prisma/cli-engine';
import { defineConfig } from '@prisma/orm-postgres/config';

export default definePrismaConfig({
  orm: defineConfig({
    contract: './prisma/contract.prisma',
    output: 'src/generated/prisma',
    migrations: { dir: 'prisma/migrations' },
    db: { connection: process.env['THREAD_GENERATION_DATABASE_URL'] ?? '' },
  }),
});
