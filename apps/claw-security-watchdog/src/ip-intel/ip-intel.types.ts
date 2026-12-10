export interface ParsedAddress {
  family: 4 | 6;
  value: bigint;
}

export interface AddressLocation {
  country: string | null;
  asn: number | null;
  organisation: string | null;
}

export interface AddressRange {
  start: bigint;
  end: bigint;
  location: AddressLocation;
}

/** Ranges of each family, sorted by start. */
export interface RangeDatabase {
  4: AddressRange[];
  6: AddressRange[];
}

export interface CountedValue {
  value: string;
  count: number;
}

/** What our own database remembers about one address. */
export interface AddressActivity {
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  events: number;
  alertsByKind: CountedValue[];
  outcomes: CountedValue[];
  bans: { at: string; jail: string }[];
  recent: {
    id: string;
    detectedAt: string;
    kind: string;
    summary: string;
    outcome: string | null;
  }[];
}

export interface AddressProfile extends AddressActivity {
  address: string;
  databaseAvailable: boolean;
  location: AddressLocation | null;
  tags: string[];
}

export interface AddressActivityReaderPort {
  /** `sources` are the spellings of one address as `source` may have stored it. */
  addressActivity(sources: string[]): Promise<AddressActivity>;
}

export interface IpIntelFiles {
  databaseFile: string | null;
  torExitFile: string | null;
}
