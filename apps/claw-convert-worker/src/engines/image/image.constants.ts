import { FileFormat, FileOpType } from '@claw/shared-types';

import type { MetadataKind } from './image.types';

/** What `file-type` must say the first bytes are before anything else reads them. */
export const RASTER_INPUTS: ReadonlyMap<FileFormat, readonly string[]> = new Map([
  [FileFormat.PNG, ['png', 'apng']],
  [FileFormat.JPG, ['jpg']],
  [FileFormat.WEBP, ['webp']],
  [FileFormat.GIF, ['gif']],
  [FileFormat.TIFF, ['tif']],
  [FileFormat.BMP, ['bmp']],
  [FileFormat.HEIC, ['heic']],
]);

export const RASTER_OUTPUTS: readonly FileFormat[] = [
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.WEBP,
  FileFormat.GIF,
  FileFormat.TIFF,
  FileFormat.BMP,
];

/** Outputs a byte target can be searched for. */
export const TARGETABLE_OUTPUTS: readonly FileFormat[] = [
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.WEBP,
  FileFormat.GIF,
  FileFormat.TIFF,
  FileFormat.PDF,
];

export const METADATA_KINDS: readonly MetadataKind[] = ['exif', 'xmp', 'iptc'];

export const ANIMATED_OUTPUTS: readonly FileFormat[] = [FileFormat.GIF, FileFormat.WEBP];

export const OPAQUE_OUTPUTS: readonly FileFormat[] = [FileFormat.JPG, FileFormat.BMP];

export const QR_OUTPUTS: readonly FileFormat[] = [FileFormat.PNG, FileFormat.JPG, FileFormat.SVG];

export const SUPPORTED_OPS: readonly FileOpType[] = [
  FileOpType.RESIZE,
  FileOpType.CROP,
  FileOpType.ROTATE,
  FileOpType.COMPRESS,
  FileOpType.METADATA,
  FileOpType.MERGE,
  FileOpType.WATERMARK,
];

// invariant(wire): sizes a .ico and a web app manifest are defined to carry
export const ICO_SIZES: readonly number[] = [16, 32, 48];
// invariant(wire): the icon names and sizes browsers and launchers ask for
export const ICON_PNGS: readonly (readonly [string, number])[] = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
];
// invariant(wire): a maskable icon keeps its subject inside the middle 80 percent
export const MASKABLE_SAFE_RATIO = 0.8;
// invariant(wire): the largest entry an .ico directory can describe
export const ICO_MAX_EDGE = 256;
// invariant(wire): the largest side libwebp can write
export const WEBP_MAX_EDGE = 16_383;
// invariant(wire): the quiet zone the QR specification requires, in modules
export const QR_MARGIN = 4;
// invariant(security): schemes that run code when a scanner opens them
export const QR_REFUSED_SCHEMES = /^\s*(?:javascript:|vbscript:|data:text\/html)/iu;
// invariant(wire): PDF points per CSS pixel
export const PDF_POINTS_PER_PIXEL = 0.75;
// invariant(wire): the longest page side PDF readers accept, in points
export const PDF_MAX_POINTS = 14_400;
// invariant(math): gif encoder error scales run to 32 and 256; lower quality allows more of it
export const GIF_FRAME_ERROR = 32;
// invariant(provider-limit): the palette sizes sharp can write (1, 2, 4 or 8 bits a pixel), each
// with the lowest quality that gets it
export const GIF_COLOURS: readonly (readonly [number, number])[] = [
  [50, 256],
  [15, 16],
  [5, 4],
];
// invariant(math): the bounds of an encoder quality scale
export const QUALITY_FLOOR = 1;
// invariant(math): the top of an encoder quality scale
export const QUALITY_CEILING = 95;
// invariant(security): longest provenance value copied into a produced file
export const PROVENANCE_MAX_CHARS = 500;
// invariant(security): no drawing has an element with more; the reader needs the square of their number
export const SVG_MAX_ATTRIBUTES = 1000;
// invariant(security): deeper SVG nesting than this is an attack, not a drawing
export const SVG_MAX_DEPTH = 64;
// invariant(wire): fully transparent padding
export const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

// invariant(wire): the maskable icon file name
export const MASKABLE = 'icon-maskable-512.png';

// invariant(wire): the icon entries of a web app manifest
export const MANIFEST = {
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: `/${MASKABLE}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

// invariant(security): who made it and how, and the rights notice; never places or devices
export const FIELDS = ['Iptc4xmpExt:DigitalSourceType', 'photoshop:Credit', 'dc:rights'] as const;

// invariant(wire): XML escapes
export const ENTITIES = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
]);

// invariant(security): drawing elements only; no script, foreignObject, animation or anchor
export const ELEMENTS = new Set(
  (
    'svg g defs title desc metadata symbol use switch style path rect circle ellipse line ' +
    'polyline polygon text tspan textPath image marker pattern clipPath mask linearGradient ' +
    'radialGradient stop filter feBlend feColorMatrix feComponentTransfer feComposite ' +
    'feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood ' +
    'feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset ' +
    'fePointLight feSpecularLighting feSpotLight feTile feTurbulence'
  ).split(' '),
);
// invariant(security): a document type with no declarations of its own, as most drawing programs
// write; it is cut out, so nothing it names is ever loaded
export const PLAIN_DOCTYPE = /<!DOCTYPE\s+svg\b[^<>[\]]*>/iu;
/** What a drawing falls back to; without a name the renderer takes any font, even a display one. */
export const SVG_FONT = 'Noto Sans';
/** Letters that change shape or place next to each other; resvg draws boxes or overlaps for them. */
export const SHAPED_LETTER =
  /[^\p{ASCII}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\P{L}]/u;
// invariant(provider-limit): the density at which librsvg draws one CSS pixel as one pixel
export const SVG_DENSITY = 72;
// invariant(provider-limit): lowest and highest density the sharp library accepts for a drawing
export const SVG_DENSITY_RANGE = { MIN: 1, MAX: 100_000 } as const;
// invariant(math): how much of the diagonal and of the height the words of a watermark may take
export const WATERMARK_SHARE = { LENGTH: 0.75, HEIGHT: 0.2 } as const;
// invariant(math): the dark edge that keeps pale words readable on a white picture, by their height
export const WATERMARK_EDGE = 0.03;
// invariant(wire): the SVG namespace
export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

// invariant(security): only inline rasters may be embedded
export const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif);base64,([a-z0-9+/=\s]+)$/iu;
/** What libvips says when its scratch files no longer fit. */
export const DISK_FULL_MESSAGE = /no space left/iu;
