#!/bin/sh
# Makes the shaped-text PDFs of cases/pdf.mjs with Graphviz (pango and cairo), which the worker image does not hold.
# Run it only to change them; the files are committed. The fonts are Noto (SIL OFL 1.1), embedded as subsets.
#
#   docker run --rm -v "$PWD/scripts/qa/file-studio/fixtures/pdf:/out" debian:bookworm-slim sh /out/make.sh
set -eu
command -v dot >/dev/null || {
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends graphviz fonts-noto-core fonts-noto-cjk >/dev/null
}
draw() {
  printf 'graph { node [shape=box fontname="%s" fontsize=24]; a [label="%s"] }' "$3" "$2" | dot -Tpdf -o "/out/$1"
}
draw Arabic.pdf 'فاتورة رقم 4821 مدفوعة بالكامل' 'Noto Naskh Arabic'
draw Hebrew.pdf 'חשבונית מספר 17 שולמה' 'Noto Sans Hebrew'
draw ar.pdf 'مرحبا بالعالم 2026' 'Noto Naskh Arabic'
draw zh.pdf '你好，世界' 'Noto Sans CJK SC'
