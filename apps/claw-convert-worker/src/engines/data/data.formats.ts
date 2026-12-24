import { FileFormat } from '@claw/shared-types';

import type { DataReader, DataWriter } from './data.types';
import { readDelimited } from './readers/delimited.reader';
import { readJson } from './readers/json.reader';
import { readOds } from './readers/ods.reader';
import { readParquet } from './readers/parquet.reader';
import { readToml } from './readers/toml.reader';
import { readXlsx } from './readers/xlsx.reader';
import { readXml } from './readers/xml.reader';
import { readYaml } from './readers/yaml.reader';
import { delimitedWriter } from './writers/delimited.writer';
import { writeOds } from './writers/ods.writer';
import { writeParquet } from './writers/parquet.writer';
import { writeSql } from './writers/sql.writer';
import { writeJson, writeToml, writeYaml } from './writers/tree.writer';
import { writeXlsx } from './writers/xlsx.writer';
import { writeXml } from './writers/xml.writer';

export const DATA_READERS: ReadonlyMap<FileFormat, DataReader> = new Map<FileFormat, DataReader>([
  [FileFormat.CSV, readDelimited],
  [FileFormat.TSV, readDelimited],
  [FileFormat.TXT, readDelimited],
  [FileFormat.JSON, readJson],
  [FileFormat.YAML, readYaml],
  [FileFormat.XML, readXml],
  [FileFormat.TOML, readToml],
  [FileFormat.XLSX, readXlsx],
  [FileFormat.ODS, readOds],
  [FileFormat.PARQUET, readParquet],
]);

export const DATA_WRITERS: ReadonlyMap<FileFormat, DataWriter> = new Map<FileFormat, DataWriter>([
  [FileFormat.CSV, delimitedWriter(',')],
  [FileFormat.TSV, delimitedWriter('\t')],
  [FileFormat.JSON, writeJson],
  [FileFormat.YAML, writeYaml],
  [FileFormat.XML, writeXml],
  [FileFormat.TOML, writeToml],
  [FileFormat.SQL, writeSql],
  [FileFormat.XLSX, writeXlsx],
  [FileFormat.ODS, writeOds],
  [FileFormat.PARQUET, writeParquet],
]);
