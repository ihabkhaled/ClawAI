-- File studio, first of two releases (expand, then use): the formats and kinds the next release writes, and nothing that
-- writes them. A release whose database client knows these values can read every later row, so going back to it needs
-- no repair. Additive and safe to re-run: every existing row becomes kind DOCUMENT, which is what made it.
-- Keep it apart from any row that uses a value: Postgres refuses a value its own transaction added.
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'ICS';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'VCF';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'SRT';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'VTT';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'IPYNB';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'TEX';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'EPUB';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'STL';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'ODT';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'RTF';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'PNG';
ALTER TYPE "FileFormat" ADD VALUE IF NOT EXISTS 'SVG';

DO $$ BEGIN
  CREATE TYPE "FileGenerationKind" AS ENUM ('DOCUMENT', 'NICHE', 'VISUAL', 'PROJECT', 'TRANSLATION');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "file_generations"
  ADD COLUMN IF NOT EXISTS "kind" "FileGenerationKind" NOT NULL DEFAULT 'DOCUMENT';
