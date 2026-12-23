# Independent readers for scripts/qa/file-studio/cases/niche.mjs. Built and removed by hand; never deployed.
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui epubcheck poppler-utils \
    zbar-tools fonts-noto-core fonts-noto-cjk texlive-xetex texlive-lang-arabic \
    texlive-fonts-recommended librsvg2-bin imagemagick && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir ebooklib icalendar recurring-ical-events vobject nbformat nbclient \
    ipykernel trimesh numpy scipy networkx odfpy pysrt webvtt-py striprtf python-docx openpyxl \
    python-pptx pymupdf pillow opencv-python-headless lxml
