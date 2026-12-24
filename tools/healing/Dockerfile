# The image of a repair run: the committed coding agent, its dependencies and its built headless command.
# Built by a person with `node tools/healing/heal-runner.mjs --build-image`; a run itself has no network.
FROM node:24-bookworm-slim
RUN node -e "const[a,b,c]=process.versions.node.split('.').map(Number),f={22:[23,4],24:[22,1],26:[12,1]}[a];if(!(a>26||f&&(b>f[0]||b===f[0]&&c>=f[1]))){console.error('Node '+process.version+' is below the CVE-2026-111497 floor');process.exit(1)}"
WORKDIR /opt/agent
COPY . .
RUN npm ci --ignore-scripts --no-audit --no-fund && node esbuild.mjs && chown -R node:node /opt/agent/node_modules
USER node
