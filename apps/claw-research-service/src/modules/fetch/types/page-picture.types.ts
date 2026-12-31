/** One cached page that names a picture. */
export type PagePictureRow = { key: string; finalUrl: string | null; pictureUrl: string };

/** `url` is the page address exactly as the caller sent it. */
export type PagePicture = { url: string; pictureUrl: string };

/** The asked addresses the domain lists allow; the rest are left out. */
export type AllowedAddressesResponse = { allowed: string[] };

export type PagePicturesResponse = { pictures: PagePicture[] };
