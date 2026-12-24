# The image of a repair run: the committed coding agent, its dependencies and its built headless command.
# Built by a person with `node tools/healing/heal-runner.mjs --build-image`; a run itself has no network.
# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
WORKDIR /opt/agent
COPY . .
# A repair run calls `node` only. npm carries its own libraries, which fail the image scan (ADR-246).
RUN npm ci --ignore-scripts --no-audit --no-fund && node esbuild.mjs \
  && chown -R node:node /opt/agent/node_modules \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm
USER node
