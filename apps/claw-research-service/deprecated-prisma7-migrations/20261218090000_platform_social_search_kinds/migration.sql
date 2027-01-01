-- Deep research: keyword search on open social networks (Bluesky, Mastodon, Lemmy). New values of an existing enum, in a
-- migration of their own because PostgreSQL cannot use an enum value in the transaction that adds it. Additive and
-- idempotent; no row changes. The new platform rows are inserted by the boot seeder, never by this file.
ALTER TYPE "PlatformApiKind" ADD VALUE IF NOT EXISTS 'BLUESKY_SEARCH';
ALTER TYPE "PlatformApiKind" ADD VALUE IF NOT EXISTS 'MASTODON_TAG';
ALTER TYPE "PlatformApiKind" ADD VALUE IF NOT EXISTS 'LEMMY_SEARCH';
