# Change - Highlight uploads are checked first and survive navigation and reloads

## Files

- `apps/claw-frontend/src/components/highlights/*`
- `apps/claw-frontend/src/components/layout/*`
- `apps/claw-frontend/src/hooks/highlights/*`
- `apps/claw-frontend/src/services/highlights/*`
- `apps/claw-frontend/src/services/auth/auth.service.ts`
- `apps/claw-frontend/src/stores/highlight-upload.store.ts`
- `apps/claw-frontend/src/utilities/highlight-*`
- `apps/claw-frontend/src/utilities/blob-read.utility.ts`
- `apps/claw-frontend/src/utilities/__tests__/highlight-*`
- `apps/claw-frontend/src/constants/highlight-*`
- `apps/claw-frontend/src/enums/highlight.enum.ts`
- `apps/claw-frontend/src/types/highlight*`
- `apps/claw-frontend/src/lib/i18n/locales/highlights/*`
- `apps/claw-live-service/src/modules/highlights/**`
- `packages/shared-types/src/types/highlight-*`

## Before

A file over the length limit uploaded completely before the server refused it. Leaving the page or reloading lost the upload.

## Change

The browser checks type, size, length and picture size before sending. The upload lives in a store and manager outside the page,
floats on other pages, pauses, resumes, stops, and asks to continue after a reload or reopen. The server keeps a partial upload for
a configurable number of hours (ADR-254 amendment).

## Now

A refused file costs no upload. A running upload continues while the user works elsewhere.

## Why

The owner uploaded a 3 GB file longer than the limit and it started anyway.
