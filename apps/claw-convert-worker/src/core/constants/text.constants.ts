/** A run `pdftotext` marked. `(?! )` keeps its blanks in one piece: a mark that never closes costs nothing. */
export const EMBEDDED_RUN = /[\u202A\u202B]( *)(?! )([^\u202A-\u202C]*)\u202C/gu;
export const DIRECTION_MARKS = /[\u202A-\u202C]/gu;
