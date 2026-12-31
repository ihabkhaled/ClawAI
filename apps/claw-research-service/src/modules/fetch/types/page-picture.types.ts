/** One cached page that names a picture. */
export type PagePictureRow = { key: string; finalUrl: string | null; pictureUrl: string };

/** `url` is the page address exactly as the caller sent it. */
export type PagePicture = { url: string; pictureUrl: string };

export type PagePicturesResponse = { pictures: PagePicture[] };
