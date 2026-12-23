import { BarcodeFormat } from '../enums/visual.enum';

// invariant(wire): the bar tables of GS1 EAN/UPC and ISO/IEC 15417 (Code 128).

/** Widths of space, bar, space, bar for each digit in the left half ("L" set). */
export const EAN_DIGITS: readonly string[] =
  '3211 2221 2122 1411 1132 1231 1114 1312 1213 3112'.split(' ');
/** Which left digits of an EAN-13 are written backwards ("G"): that is how its first digit is told. */
export const EAN_PARITY: readonly string[] =
  'LLLLLL LLGLGG LLGGLG LLGGGL LGLLGG LGGLLG LGGGLL LGLGLG LGLGGL LGGLGL'.split(' ');
export const EAN_SIDE = '111';
export const EAN_MIDDLE = '11111';

/** Digits of a shop code without its check digit. */
export const SHOP_DIGITS: ReadonlyMap<BarcodeFormat, number> = new Map([
  [BarcodeFormat.EAN13, 12],
  [BarcodeFormat.EAN8, 7],
  [BarcodeFormat.UPCA, 11],
]);

/** Bar and space widths of the 106 symbols of Code 128, then its stop. */
export const CODE_128: readonly string[] = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 ' +
  '122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 ' +
  '321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 ' +
  '211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 ' +
  '213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 ' +
  '121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 ' +
  '241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 ' +
  '412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 ' +
  '211214 211232 2331112'
).split(' ');
export const CODE_128_START_B = 104;
export const CODE_128_START_C = 105;
export const CODE_128_STOP = 106;

/** Drawing sizes: a module is the thinnest bar, in points. */
export const BARCODE = { module: 2, height: 96, quietModules: 12, textRow: 20 } as const;
