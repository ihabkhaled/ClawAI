/** Why a seeded domain is switched off: the home page checked on 2026-12-17 was hijacked, parked, a gambling page, for sale, or the name no longer resolves. */
export const CatalogSwitchOffReason = {
  HIJACKED: 'HIJACKED',
  PARKED: 'PARKED',
  GAMBLING: 'GAMBLING',
  FOR_SALE: 'FOR_SALE',
  NOT_RESOLVING: 'NOT_RESOLVING',
} as const;
export type CatalogSwitchOffReason =
  (typeof CatalogSwitchOffReason)[keyof typeof CatalogSwitchOffReason];

/** Seeded rows to switch off at boot, only while nobody has edited them (see the seeder). */
export const CATALOG_SEED_SWITCHED_OFF: readonly {
  domain: string;
  reason: CatalogSwitchOffReason;
}[] = [
  { domain: 'congoindependant.com', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'lepatriote.net', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'shegerinfo.com', reason: CatalogSwitchOffReason.PARKED },
  { domain: 'mediafax.co.mz', reason: CatalogSwitchOffReason.PARKED },
  { domain: 'newera.com.na', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'sierraexpressmedia.com', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'majira.co.tz', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'channela.com', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'globalnewlightofmyanmar.com', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'suaratimorlorosae.com', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'etelasaimaa.fi', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'tojnews.org', reason: CatalogSwitchOffReason.GAMBLING },
  { domain: 'onuci.org', reason: CatalogSwitchOffReason.HIJACKED },
  { domain: 'gdn.bh', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: '100noticias.com.ni', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'macaodailytimes.com.mo', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'pontofinal.mo', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'asia-plus.tj', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'kabulnow.af', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'tishreen.news', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'radioprogreso.hn', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'ennahar.dz', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'carta.co.mz', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'newshawks.co.zw', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'localcall.org.il', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'nan.ng', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'eba.et', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'addisstandard.net', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'gbc.gh', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'joliba.tv', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'inyenyerinews.com', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'ojoconmipajaro.com', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'jamnews.net', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'mediazona.by', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'publika.md', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'gazeta-express.com', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'laindustria.pe', reason: CatalogSwitchOffReason.NOT_RESOLVING },
  { domain: 'hornafrik.com', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'theantdaily.com', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'wasafi.com', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'jambonews.com', reason: CatalogSwitchOffReason.FOR_SALE },
  { domain: 'freedomnewspaper.com', reason: CatalogSwitchOffReason.HIJACKED },
  { domain: 'tvri.co.id', reason: CatalogSwitchOffReason.HIJACKED },
  { domain: 'nordsudjournal.com', reason: CatalogSwitchOffReason.PARKED },
  { domain: 'kooapp.com', reason: CatalogSwitchOffReason.PARKED },
];
