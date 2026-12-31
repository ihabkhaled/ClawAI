# 07 — Backend Controllers and Transport

## Purpose

Controllers are the thinnest layer: they translate transport (HTTP/SSE) into a
single service call and translate the result back. Keeping them dumb means all
logic is testable without HTTP, and errors are handled in exactly one place.

## Applies to

`apps/claw-*/src/**/*.controller.ts` and SSE controllers.

## Mandatory rules

1. **3-line methods only:** extract params, call ONE service method, return.
2. **No `try/catch` and no `throw`** in controllers — the `GlobalExceptionFilter`
   turns `BusinessException`/`EntityNotFoundException` into responses.
3. **No business logic, no branching, no DB access** — delegate everything.
4. **Validate input with a Zod DTO** applied via the validation pipe (see
   [11](11-dtos-and-validation.md)); controllers never hand-parse the body.
5. **Guards enforce auth/RBAC** — `AuthGuard`, `RolesGuard`, and permission
   decorators live on the controller/route, not as inline checks (see [16](16-authentication-and-authorization.md)).
6. **SSE endpoints follow the streaming contract:** `@SkipLogging()`,
   `@SkipThrottle()`, exclude from pino autoLogging, and require
   `proxy_buffering off` in nginx. Never use `EventSource` (it can't set auth headers).
7. **API routes are prefixed `api/v1`** and mapped in `infra/nginx/nginx.conf`.
8. **A filename goes into `Content-Disposition` only through
   `contentDispositionHeader(type, filename)`** from `@claw/shared-utilities`.
   It writes the real name as RFC 5987 `filename*` and a printable-ASCII
   `filename=` fallback. Node refuses header bytes above U+00FF, so a raw
   `filename="${name}"` made every Arabic, Chinese or "Wi‑Fi" titled download
   a 500 (found by the F4 file matrix, 2026-09-19). Enforced by
   `tools/__tests__/content-disposition-helper.test.mjs`.
9. **A list, status or metadata response never carries stored bytes or whole documents.** Leave
   base64 `content`, extracted or generated text, raw payloads and snapshots out of the query
   (`omit`) and the view; the full thing has its own download or single-item route, and a viewer
   gets a bounded preview. Production 2026-11-29: the file list answered 41-113 MB and phones showed
   "Could not load your files". Each list repository has a spec asserting its `omit`
   (`files`, `file-generation`, `context-pack-version`, `fetch-job`, `webhook-delivery`);
   `scripts/qa/live-files-response-size.mjs` proves file routes up to 50 MB.
   Leaving a column out of the reply is not enough: leave it out of the query. A text upload is
   stored whole in `extractedText`, so a list that only dropped it from the reply read 360 MB to
   answer 10 KB (stress test 2026-11-29; `scripts/qa/stress-files.mjs`).

## Prohibited patterns

- `try { … } catch { throw new BusinessException(…) }` inside a controller.
- More than one service call per endpoint, or any logic between calls.
- Returning a raw Prisma model (leaks internal fields) — services map to DTOs.
- JWTs in URL query params (they leak to logs/history/Referer).
- ``'Content-Disposition': `attachment; filename="${name}"` `` with a name that is
  not ASCII by construction.

## Correct pattern

```ts
// apps/claw-chat-service/src/modules/chat-messages/controllers/chat-messages.controller.ts (abridged)
@Post()
async create(
  @CurrentUser() user: AuthenticatedUser,
  @Req() req: Request,
  @Body(new ZodValidationPipe(createMessageSchema)) dto: CreateMessageDto,
  @ZeroRetentionRequested() zeroRetention: boolean,
): Promise<ChatMessage> {
  return this.chatMessagesService.createMessage(user.id, dto, extractBearer(req), zeroRetention);
}
```

## Enforcement

- **Oxlint** (controller-file restrictions) — bans `try/catch`, `throw`, inline
  declarations, and enforces the ~3-line method ceiling.
- **Architecture test** — controllers do not import repositories/Prisma.
- **Knowledge check** — `.ai/manifests/{api-endpoints,nginx-routes}.json` must
  list any new route.

- Mechanism: `tools/lint/architecture/rules/controller-no-logic.mjs` - no logic in controllers.

## Related skills

- [02-service-scaffold](../skills/02-service-scaffold.md)

## Related context

- Root `CLAUDE.md` — "Controller Rules", "Phase 4: SSE / Real-time Features".

## Definition of done

- [ ] Every method is extract → one service call → return.
- [ ] No `try/catch`/`throw`/logic/DB access in the controller.
- [ ] New routes added to nginx and the endpoint manifest.
- [ ] SSE routes follow the streaming contract.

## Choosing an uploaded file attaches a reference (2026-11-29)

The file is never downloaded and uploaded again, on any surface, the Files page included. Doing so made large files very slow.
