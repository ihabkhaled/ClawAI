/** The only programs an engine may start. Add one here together with its Dockerfile package. */
export enum ExternalTool {
  FFMPEG = 'ffmpeg',
  FFPROBE = 'ffprobe',
  QPDF = 'qpdf',
  PDFTOTEXT = 'pdftotext',
  PDFTOPPM = 'pdftoppm',
  PDFINFO = 'pdfinfo',
  PDFIMAGES = 'pdfimages',
  TESSERACT = 'tesseract',
  SEVEN_ZIP = '7zz',
  BSDTAR = 'bsdtar',
  HEIF_CONVERT = 'heif-convert',
}
