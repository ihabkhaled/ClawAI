# Change - Watchdog verdicts, search, export, tabs and quieter detectors

## Files

- `apps/claw-security-watchdog/src/**`
- `apps/claw-frontend/src/app/(portal)/admin/security/watchdog/*`
- `apps/claw-frontend/src/components/admin/watchdog/*`
- `apps/claw-frontend/src/hooks/admin/*`
- `apps/claw-frontend/src/enums/watchdog-*`
- `apps/claw-frontend/src/utilities/watchdog-*`
- `apps/claw-frontend/src/utilities/__tests__/watchdog-*`
- `apps/claw-frontend/src/utilities/__tests__/admin-policy-fields.utility.test.ts`
- `apps/claw-frontend/src/utilities/response-headers.utility.ts`
- `apps/claw-frontend/src/types/*watchdog*`
- `apps/claw-frontend/src/types/api.types.ts`
- `apps/claw-frontend/src/types/index.ts`
- `apps/claw-frontend/src/constants/*watchdog*`
- `apps/claw-frontend/src/constants/route-permissions.constants.ts`
- `apps/claw-frontend/src/constants/routes.constants.ts`
- `apps/claw-frontend/src/repositories/**`
- `apps/claw-frontend/src/services/shared/api-client.ts`
- `apps/claw-frontend/src/lib/i18n/**/*watchdog*`
- `infra/host/refresh-crawler-ranges.sh`
- `infra/nginx/locations.conf`
- `infra/nginx/nginx.distributed.conf.template`
- `packages/shared-utilities/package.json`
- `tools/__tests__/watchdog-admin-route-only.test.mjs`
- `wiki/*`

## Before

One page loaded every section. Alerts had no search or paging, nothing could be exported, and most events were expected behaviour
reported as threats.

## Change

Verdicts, one search syntax, CSV/JSON/Markdown export, six URL tabs, narrower detectors and two "it succeeded" detectors (ADR-277).
The new admin routes are listed in the anchored nginx location. The export header uses the shared helper through a new
`@claw/shared-utilities/content-disposition` entry.

## Now

An admin can browse, search and export by tab, and the verdict says whether a row is an incident, an attack or noise.

## Why

The owner could not tell real incidents from flags or hand them to a security engineer.
