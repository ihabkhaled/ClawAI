# For ./run.mjs. Built and removed by hand; never deployed.
# maker: the fonts and base of the production image, and only those, so a missing font shows here too.
FROM node:26-bookworm-slim AS maker
RUN node -e "const[a,b,c]=process.versions.node.split('.').map(Number),f={22:[23,4],24:[22,1],26:[12,1]}[a];if(!(a>26||f&&(b>f[0]||b===f[0]&&c>=f[1]))){console.error('Node '+process.version+' is below the CVE-2026-111497 floor');process.exit(1)}"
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
