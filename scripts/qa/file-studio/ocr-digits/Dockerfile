# The convert worker with common Arabic and Persian fonts, for `run-worker-cases.mjs digits` only.
#   docker build -t fsocr-worker --build-arg WORKER=<worker image> scripts/qa/file-studio/ocr-digits
ARG WORKER=claw-convert-worker:smoke
FROM ${WORKER}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    fonts-hosny-amiri fonts-hosny-thabit fonts-sil-scheherazade fonts-kacst-one fonts-kacst \
    fonts-farsiweb fonts-freefarsi fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*
USER convert
