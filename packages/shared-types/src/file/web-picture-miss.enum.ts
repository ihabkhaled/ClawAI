/** Why a picture from a cited web page is not shown. Internal: the user only sees fewer cards. */
export enum WebPictureMiss {
  /** The address is not public http(s), or it could not be read in time. */
  UNREACHABLE = 'UNREACHABLE',
  TOO_LARGE = 'TOO_LARGE',
  /** Not a JPEG, PNG, WebP or GIF by its bytes: an SVG or a web page ends here. */
  NOT_A_PICTURE = 'NOT_A_PICTURE',
  /** An icon, a logo strip or a tracking pixel. */
  TOO_SMALL = 'TOO_SMALL',
  /** The scan refused it, or gave no verdict. */
  NOT_CLEAN = 'NOT_CLEAN',
  /** No safe small copy could be made. */
  NOT_CONVERTED = 'NOT_CONVERTED',
}
