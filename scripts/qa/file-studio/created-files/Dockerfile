# For ./run.mjs. Built and removed by hand; never deployed.
# maker: the fonts and base of the production image, and only those, so a missing font shows here too.
# No default: compose (docker/node-runtime.yml) or `--build-arg NODE_VERSION=$(cat .nvmrc)` sets it.
ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS maker
ARG NODE_VERSION
RUN node -e "if(process.versions.node!==process.env.NODE_VERSION){console.error('Node '+process.version+' is not NODE_VERSION '+process.env.NODE_VERSION);process.exit(1)}"
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-core fonts-noto-cjk \
    fonts-noto-color-emoji \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /maker
ARG TYPST
ARG PDFJS
RUN npm init -y >/dev/null \
  && npm install --no-audit --no-fund --ignore-scripts \
    "@myriaddreamin/typst-ts-node-compiler@${TYPST}" "pdfjs-dist@${PDFJS}"

# reader: programs that share no code with the service.
FROM python:3.12-slim-bookworm AS reader
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui poppler-utils chromium \
    fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji fonts-crosextra-carlito \
  && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir python-docx openpyxl python-pptx lxml pillow
