# The service under test, built from this checkout on top of its own local image (which carries node_modules).
# docker build -f scripts/qa/deep-research-load/Dockerfile --build-arg SERVICE=research-service \
#   --build-arg BASE=claw-research-service:latest -t claw-drload-research .
ARG BASE
FROM ${BASE}
ARG SERVICE
USER root
RUN rm -rf /app/apps/claw-${SERVICE}/src /app/apps/claw-${SERVICE}/prisma /app/apps/claw-${SERVICE}/dist /app/packages /app/tools
COPY packages /app/packages
COPY tools /app/tools
COPY apps/claw-${SERVICE}/src /app/apps/claw-${SERVICE}/src
COPY apps/claw-${SERVICE}/prisma /app/apps/claw-${SERVICE}/prisma
COPY apps/claw-${SERVICE}/*.* /app/apps/claw-${SERVICE}/
RUN cd /app && for p in shared-constants shared-types shared-utilities shared-auth shared-settings shared-entitlements shared-rabbitmq shared-settings-nest; do (cd packages/$p && npm run build >/tmp/b.log 2>&1) || { echo "FAIL $p"; cat /tmp/b.log; exit 1; }; done
RUN cd /app/apps/claw-${SERVICE} && npx --no-install prisma7 generate && npm run build
