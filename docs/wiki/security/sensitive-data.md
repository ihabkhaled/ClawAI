# Sensitive data

<!-- akinator:generated:begin -->

## Sensitive data register

Names and locations only - this page never holds a value.

### Secret-bearing environment variables

- `ADMIN_PASSWORD` - declared in `.env.example`, `docs/16-quality-engineering/evidence/2026-09-24-live-qa-pass/README.md`, `scripts/local-runtime-probes/README.md`
- `ADMIN_TOKEN` - declared in `qa/routing-regression/README.md`
- `APP_DB_PASSWORD` - declared in `docker/docker-compose.dev.databases.yml`
- `BITBUCKET_WEBHOOK_SECRET` - declared in `.env.example`
- `BULL_AUTH_KEY` - declared in `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `CONTEXT_TOKEN_ESTIMATOR_MODE` - declared in `.env.example`
- `CRAWL4AI_API_TOKEN` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `ENCRYPTION_KEY` - declared in `.env.example`, `.github/workflows/ci.yml`, `docker/docker-compose.prod.services.yml`
- `FIGMA_WEBHOOK_SECRET` - declared in `.env.example`
- `FIRECRAWL_BULL_AUTH_KEY` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `FIRECRAWL_POSTGRES_PASSWORD` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `FIRECRAWL_RABBITMQ_PASSWORD` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `FIRECRAWL_REDIS_PASSWORD` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `GF_SECURITY_SECRET_KEY` - declared in `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `GH_TOKEN` - declared in `.github/workflows/ci.yml`, `.github/workflows/pr-feedback.yml`, `.github/workflows/publish-wiki.yml`, `.github/workflows/release.yml`
- `GITHUB_CLIENT_SECRET` - declared in `.env.example`
- `GITHUB_DEPLOY_TOKEN` - declared in `.env.example`
- `GITHUB_WEBHOOK_SECRET` - declared in `.env.example`
- `GITLAB_WEBHOOK_SECRET` - declared in `.env.example`
- `GOOGLE_CLIENT_SECRET` - declared in `.env.example`
- `GOOGLE_CLOUD_VISION_API_KEY` - declared in `.env.example`
- `GRAFANA_SECRET_KEY` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `HIGHLIGHT_WORKER_TOKEN` - declared in `.env.example`, `docker/docker-compose.prod.services.yml`
- `HTTPS_KEY_PATH` - declared in `.env.example`
- `HUGGINGFACE_TOKEN` - declared in `.env.example`
- `INCIDENT_HEAL_TOKEN` - declared in `.env.example`
- `INDEXNOW_KEY` - declared in `.github/workflows/deploy-attempt.yml`
- `INTER_SERVICE_AUTH_TOKEN` - declared in `.env.example`, `.github/workflows/lighthouse.yml`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `JIRA_CLIENT_SECRET` - declared in `.env.example`
- `JIRA_WEBHOOK_SECRET` - declared in `.env.example`
- `JWT_SECRET` - declared in `.env.example`, `.github/workflows/ci.yml`, `docker/docker-compose.dev.services.yml`, `docker/docker-compose.prod.services.yml`
- `MARGINALIA_API_KEY` - declared in `.env.example`
- `MONGO_INITDB_ROOT_PASSWORD` - declared in `docker/docker-compose.dev.databases.yml`, `docker/docker-compose.prod.databases.yml`
- `MONGO_PASSWORD` - declared in `.env.example`, `docker/docker-compose.dev.databases.yml`, `docker/docker-compose.prod.databases.yml`
- `NEXT_PUBLIC_PAYMOB_PUBLIC_KEY` - declared in `.env.example`, `docker/docker-compose.dev.services.yml`
- `OLLAMA_API_KEY` - declared in `.env.example`
- `PAYMENT_TOKEN_ENCRYPTION_KEY` - declared in `.env.example`, `.github/workflows/ci.yml`, `docker/docker-compose.prod.services.yml`
- `PAYMENT_TOKEN_KEY_VERSION` - declared in `.env.example`
- `PAYMOB_API_KEY` - declared in `.env.example`
- `PAYMOB_HMAC_SECRET` - declared in `.env.example`
- ... and 69 more

### Secret-bearing files

| File                           | Tracked | Gitignored | Severity |
| ------------------------------ | ------- | ---------- | -------- |
| `certs/claw.key`               | no      | yes        | ok       |
| `certs/rootCA.pem`             | no      | yes        | ok       |
| `infra/nginx/.env.distributed` | yes     | no         | HIGH     |

### PII-ish and credential fields in schemas

- `apps/claw-agent-service/prisma/contract.prisma:90` `tokenClass` - credential
- `apps/claw-agent-service/prisma/contract.prisma:481` `tokenHash` - credential
- `apps/claw-agent-service/prisma/contract.prisma:522` `webhookSecretVersion` - credential
- `apps/claw-agent-service/prisma/contract.prisma:564` `tokenHash` - credential
- `apps/claw-agent-service/prisma/contract.prisma:565` `tokenPrefix` - credential
- `apps/claw-auth-service/prisma/contract.prisma:61` `dailyTokenQuota` - credential
- `apps/claw-auth-service/prisma/contract.prisma:62` `weeklyTokenQuota` - credential
- `apps/claw-auth-service/prisma/contract.prisma:63` `monthlyTokenQuota` - credential
- `apps/claw-auth-service/prisma/contract.prisma:234` `email` - PII
- `apps/claw-auth-service/prisma/contract.prisma:236` `passwordHash` - credential
- `apps/claw-auth-service/prisma/contract.prisma:246` `emailVerifiedAt` - PII
- `apps/claw-auth-service/prisma/contract.prisma:247` `firstName` - PII
- `apps/claw-auth-service/prisma/contract.prisma:248` `lastName` - PII
- `apps/claw-auth-service/prisma/contract.prisma:249` `phone` - PII
- `apps/claw-auth-service/prisma/contract.prisma:250` `mustChangePassword` - credential
- `apps/claw-auth-service/prisma/contract.prisma:293` `emailChangeRequests` - PII
- `apps/claw-auth-service/prisma/contract.prisma:294` `emailVerificationTokens` - PII
- `apps/claw-auth-service/prisma/contract.prisma:297` `passwordResetTokens` - credential
- `apps/claw-auth-service/prisma/contract.prisma:716` `encryptedToken` - credential
- `apps/claw-auth-service/prisma/contract.prisma:717` `tokenLastFour` - credential
- `apps/claw-auth-service/prisma/contract.prisma:754` `newEmail` - PII
- `apps/claw-auth-service/prisma/contract.prisma:756` `oldEmailOtpHash` - PII
- `apps/claw-auth-service/prisma/contract.prisma:757` `oldEmailOtpExpiresAt` - PII
- `apps/claw-auth-service/prisma/contract.prisma:758` `oldEmailAttempts` - PII
- `apps/claw-auth-service/prisma/contract.prisma:759` `oldEmailVerifiedAt` - PII
- `apps/claw-auth-service/prisma/contract.prisma:760` `newEmailTokenHash` - PII
- `apps/claw-auth-service/prisma/contract.prisma:761` `newEmailExpiresAt` - PII
- `apps/claw-auth-service/prisma/contract.prisma:781` `tokenHash` - credential
- `apps/claw-auth-service/prisma/contract.prisma:862` `tokenHash` - credential
- `apps/claw-auth-service/prisma/contract.prisma:863` `tokenPrefix` - credential
- `apps/claw-auth-service/prisma/contract.prisma:880` `tokenHash` - credential
- `apps/claw-auth-service/prisma/contract.prisma:923` `dailyTokenLimitOverride` - credential
- `apps/claw-auth-service/prisma/contract.prisma:1137` `refreshTokenHash` - credential
- `apps/claw-auth-service/prisma/contract.prisma:1148` `ipAddress` - PII
- `apps/claw-auth-service/prisma/contract.prisma:1436` `emailEnabled` - PII
- `apps/claw-connector-service/prisma/contract.prisma:47` `apiKeyUrl` - credential
- `apps/claw-image-service/prisma/contract.prisma:335` `endCard` - financial
- `apps/claw-incident-service/prisma/contract.prisma:61` `claimTokenHash` - credential
- `apps/claw-live-service/prisma/contract.prisma:499` `refreshTokenCipher` - credential
- `apps/claw-live-service/prisma/contract.prisma:506` `tokenVersion` - credential
- ... and 246 more

### Logging that mentions those fields

- `agent-cli/src/commands/start.command.js:193`
- `apps/claw-agent-service/src/modules/agent/managers/refresh-cleanup.manager.ts:19`
- `apps/claw-agent-service/src/modules/agent/services/routine-secret.service.ts:181`
- `apps/claw-auth-service/src/common/utilities/hashing.utility.ts:9`
- `apps/claw-auth-service/src/common/utilities/hashing.utility.ts:18`
- `apps/claw-auth-service/src/common/utilities/hashing.utility.ts:23`
- `apps/claw-auth-service/src/common/utilities/hashing.utility.ts:27`
- `apps/claw-auth-service/src/common/utilities/jwt.utility.ts:27`
- `apps/claw-auth-service/src/common/utilities/jwt.utility.ts:42`
- `apps/claw-auth-service/src/common/utilities/jwt.utility.ts:44`
- `apps/claw-auth-service/src/modules/abuse-defense/__tests__/attack-block-journey.spec.ts:121`
- `apps/claw-auth-service/src/modules/anti-abuse/adapters/captcha-http.adapter.ts:24`
- `apps/claw-auth-service/src/modules/anti-abuse/services/__tests__/login-screening.service.spec.ts:26`
- `apps/claw-auth-service/src/modules/anti-abuse/services/login-screening.service.ts:104`
- `apps/claw-auth-service/src/modules/anti-abuse/services/login-screening.service.ts:121`
- `apps/claw-auth-service/src/modules/anti-abuse/services/login-screening.service.ts:163`
- `apps/claw-auth-service/src/modules/anti-abuse/utilities/__tests__/small-utilities.spec.ts:81`
- `apps/claw-auth-service/src/modules/anti-abuse/utilities/__tests__/small-utilities.spec.ts:83`
- `apps/claw-auth-service/src/modules/anti-abuse/utilities/anti-abuse-key.utility.ts:25`
- `apps/claw-auth-service/src/modules/auth/controllers/__tests__/auth.controller.spec.ts:190`
- `apps/claw-auth-service/src/modules/auth/controllers/web-session.controller.ts:65`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:334`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:353`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:362`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:372`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:385`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:395`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:405`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:416`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:426`
- `apps/claw-auth-service/src/modules/auth/managers/__tests__/auth.manager.spec.ts:452`
- `apps/claw-auth-service/src/modules/auth/managers/auth.manager.ts:61`
- `apps/claw-auth-service/src/modules/auth/managers/auth.manager.ts:166`
- `apps/claw-auth-service/src/modules/auth/managers/auth.manager.ts:211`
- `apps/claw-auth-service/src/modules/auth/managers/auth.manager.ts:220`
- `apps/claw-auth-service/src/modules/auth/services/auth.service.ts:55`
- `apps/claw-auth-service/src/modules/auth/services/auth.service.ts:119`
- `apps/claw-auth-service/src/modules/auth/services/auth.service.ts:123`
- `apps/claw-auth-service/src/modules/auth/services/auth.service.ts:158`
- `apps/claw-auth-service/src/modules/auth/services/auth.service.ts:188`
- ... and 109 more

### Handling rules

| Class      | Default handling                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------- |
| credential | never log, never commit, encrypt at rest, redact in ledger, rotate on exposure                     |
| PII        | never log in clear, never commit real values, encrypt at rest, redact in ledger, delete on request |
| financial  | never log, never commit, encrypt at rest, redact in ledger, tokenise where possible                |
| health     | never log, never commit, encrypt at rest, redact in ledger, restrict access                        |

Regenerate with: `python <skill>/scripts/akinator_sensitive.py register --write`.
<!-- akinator:generated:end -->

## Who rotates each secret and how

Who rotates each secret and how: _Unknown - ask the owner and record the answer._

## Where secrets live in production

Where secrets live in production: _Unknown - ask the owner and record the answer._

## Who to tell after an exposure

Who to tell after an exposure: _Unknown - ask the owner and record the answer._
