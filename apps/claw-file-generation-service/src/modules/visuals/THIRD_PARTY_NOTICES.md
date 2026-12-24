# Third-party software used to draw diagrams and charts

All are used unmodified. Their full licence texts ship inside each npm package or Debian package in the image.

| Component                                                                  | Used for                           | Licence                           | Source                                     |
| -------------------------------------------------------------------------- | ---------------------------------- | --------------------------------- | ------------------------------------------ |
| Typst, via `@myriaddreamin/typst-ts-node-compiler`                         | Text shaping, SVG and PDF          | Apache-2.0                        | https://github.com/Myriad-Dreamin/typst.ts |
| `@resvg/resvg-js` (resvg)                                                  | SVG to PNG                         | MPL-2.0                           | https://github.com/thx/resvg-js            |
| `csv-parse`                                                                | Reading CSV data                   | MIT                               | https://github.com/adaltas/node-csv        |
| `zod`                                                                      | Checking the picture description   | MIT                               | https://github.com/colinhacks/zod          |
| Noto fonts (`fonts-noto-core`, `fonts-noto-cjk`, `fonts-noto-color-emoji`) | Letters in every script, and emoji | OFL-1.1 (emoji tools: Apache-2.0) | https://github.com/notofonts               |

The other npm packages of this service are MIT, ISC, BSD or Apache-2.0 and are listed in its `package.json`.

Flowchart and mind map layout is our own code: no Graphviz is linked or shipped by this module.
