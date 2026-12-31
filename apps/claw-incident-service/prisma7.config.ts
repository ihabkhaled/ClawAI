import { defineConfig } from '@prisma/prisma7/config';

export default defineConfig({
  schema: './prisma/schema.prisma',
  datasource: { url: process.env['INCIDENT_DATABASE_URL'] ?? '' },
});
