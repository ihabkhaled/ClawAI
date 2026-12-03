export type OoxmlPackagePart = {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
};

export type ZipEndRecord = {
  at: number;
  count: number;
  directoryStart: number;
  directorySize: number;
};

export type RelationshipPartVerdict = 'ok' | 'external' | 'unreadable';

export type RelationshipTag = {
  localName: string;
  attributes: Map<string, string> | null;
  end: number;
};
