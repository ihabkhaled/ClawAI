import { FileFormat } from '@claw/shared-types';

import { verifySevenZip } from './archives/seven-zip.verifier';
import { verifyTar, verifyTarGz } from './archives/tar.verifier';
import { verifySql, verifyToml, verifyXml, verifyYaml } from './data/markup.verifier';
import { verifyParquet } from './data/parquet.verifier';
import { verifyCsv, verifyJson, verifyTsv } from './documents/data.verifier';
import { verifyDocx, verifyPptx, verifyXlsx } from './documents/ooxml.verifier';
import { verifyPdf } from './documents/pdf.verifier';
import { verifyHtml, verifyText } from './documents/text.verifier';
import { verifyZip } from './documents/zip.verifier';
import { verifyMatroska } from './media/matroska.verifier';
import { verifyMp4 } from './media/mp4.verifier';
import { verifyFlac, verifyMp3, verifyOgg, verifyOpus, verifyWav } from './media/sound.verifier';
import { verifyIcs, verifySrt, verifyVcf, verifyVtt } from './niche/lines.verifier';
import { verifyEpub, verifyOds, verifyOdt } from './niche/package.verifier';
import { verifyIpynb, verifyRtf, verifyStl, verifyTex } from './niche/source.verifier';
import { verifyPng } from './pictures/png.verifier';
import {
  verifyBmp,
  verifyGif,
  verifyIco,
  verifyJpeg,
  verifyWebp,
} from './pictures/raster.verifier';
import { verifySvg } from './pictures/svg.verifier';
import { verifyTiff } from './pictures/tiff.verifier';
import type { StructureVerifiers } from './verify.types';

/** One per format we make. A format with no verifier is never delivered. */
export const OUTPUT_VERIFIERS: StructureVerifiers = {
  [FileFormat.TXT]: verifyText,
  [FileFormat.MD]: verifyText,
  [FileFormat.HTML]: verifyHtml,
  [FileFormat.PDF]: verifyPdf,
  [FileFormat.DOCX]: verifyDocx,
  [FileFormat.XLSX]: verifyXlsx,
  [FileFormat.PPTX]: verifyPptx,
  [FileFormat.ODT]: verifyOdt,
  [FileFormat.ODS]: verifyOds,
  [FileFormat.EPUB]: verifyEpub,
  [FileFormat.RTF]: verifyRtf,
  [FileFormat.TEX]: verifyTex,
  [FileFormat.IPYNB]: verifyIpynb,
  [FileFormat.CSV]: verifyCsv,
  [FileFormat.TSV]: verifyTsv,
  [FileFormat.JSON]: verifyJson,
  [FileFormat.YAML]: verifyYaml,
  [FileFormat.XML]: verifyXml,
  [FileFormat.TOML]: verifyToml,
  [FileFormat.SQL]: verifySql,
  [FileFormat.PARQUET]: verifyParquet,
  [FileFormat.ICS]: verifyIcs,
  [FileFormat.VCF]: verifyVcf,
  [FileFormat.STL]: verifyStl,
  [FileFormat.SRT]: verifySrt,
  [FileFormat.VTT]: verifyVtt,
  [FileFormat.PNG]: verifyPng,
  [FileFormat.JPG]: verifyJpeg,
  [FileFormat.WEBP]: verifyWebp,
  [FileFormat.GIF]: verifyGif,
  [FileFormat.ICO]: verifyIco,
  [FileFormat.TIFF]: verifyTiff,
  [FileFormat.BMP]: verifyBmp,
  [FileFormat.SVG]: verifySvg,
  [FileFormat.MP3]: verifyMp3,
  [FileFormat.WAV]: verifyWav,
  [FileFormat.M4A]: verifyMp4,
  [FileFormat.OGG]: verifyOgg,
  [FileFormat.OPUS]: verifyOpus,
  [FileFormat.FLAC]: verifyFlac,
  [FileFormat.MP4]: verifyMp4,
  [FileFormat.MOV]: verifyMp4,
  [FileFormat.WEBM]: verifyMatroska,
  [FileFormat.MKV]: verifyMatroska,
  [FileFormat.ZIP]: verifyZip,
  [FileFormat.SEVEN_Z]: verifySevenZip,
  [FileFormat.TAR]: verifyTar,
  [FileFormat.TAR_GZ]: verifyTarGz,
};
