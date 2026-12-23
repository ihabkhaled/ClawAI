# Third-party software in the file conversion worker image

All of it is used unmodified. The full licence text of each part ships with it: inside each npm package, and in
`/usr/share/doc/<package>/copyright` for each Debian package. Versions are those of the image; the lock file and
`apt` hold the exact ones.

## Programs (separate processes, never linked into our code)

The worker starts each one with `runTool` and talks to it through files, standard input and output. Nothing is linked.

| Program                         | Debian package                           | Licence                                           | Used for                             |
| ------------------------------- | ---------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `ffmpeg`, `ffprobe`             | `ffmpeg`                                 | GPL build (libx264, libx265: GPL-2+); libs LGPL   | Audio and video                      |
| `pdftotext`, `pdftoppm`, others | `poppler-utils`                          | GPL-2 or GPL-3                                    | Reading PDF text and pictures        |
| `qpdf`                          | `qpdf`                                   | Apache-2.0                                        | Joining, locking and unlocking PDFs  |
| `7zz`                           | `7zip`                                   | LGPL-2.1+ and BSD-3-Clause (no RAR codec)         | 7z and ZIP                           |
| `bsdtar`                        | `libarchive-tools`                       | BSD-2-Clause                                      | Opening RAR, TAR                     |
| `heif-convert`                  | `libheif-examples`                       | LGPL-3+ (and MIT); libde265 LGPL-3+               | HEIC pictures                        |
| `tesseract`                     | `tesseract-ocr` and `tesseract-ocr-*`    | Apache-2.0 (the programme and the language files) | Reading text in scans and photos     |
| `prlimit`                       | `util-linux`                             | GPL-2+, LGPL-2.1+, BSD-3-Clause                   | Limits on a job                      |
| Fonts                           | `fonts-noto-*`, `fonts-noto-color-emoji` | SIL OFL 1.1 (emoji tools: Apache-2.0)             | Letters in every script, in drawings |

## npm packages loaded by our code

| Package                          | Licence                                              | Notes                                                                   |
| -------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `@resvg/resvg-js` (resvg)        | MPL-2.0                                              | SVG to PNG. Unmodified. Source: https://github.com/thx/resvg-js         |
| `sharp`                          | Apache-2.0                                           | Pictures. Source: https://github.com/lovell/sharp                       |
| `@img/sharp-libvips-*` (libvips) | LGPL-3.0-or-later                                    | A prebuilt shared library loaded by `sharp`, unmodified and replaceable |
| `jszip`                          | MIT or GPL-3.0-or-later                              | Used under its **MIT** option                                           |
| All the others                   | MIT, ISC, BSD, Apache-2.0, 0BSD, BlueOak-1.0.0, Zlib | Listed in `package.json`                                                |

Nothing under the GPL is linked into our own code. We do not hand this image to anybody: it runs on our own servers. If it
is ever given to someone else, the source of its GPL and LGPL parts is offered with it (Debian source packages:
https://sources.debian.org).
