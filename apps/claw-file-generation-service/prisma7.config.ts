// Prisma 7 moved the datasource URL out of schema.prisma. This file feeds
// prisma7 migrate / prisma7 db push with the connection string at CLI time.
// Runtime PrismaClient gets the URL via the driver adapter in PrismaService.
import { defineConfig } from '@prisma/prisma7/config';

export default defineConfig({
  schema: './prisma/schema.prisma',
  datasource: {
    url: process.env['FILE_GENERATION_DATABASE_URL'] ?? '',
  },
});
