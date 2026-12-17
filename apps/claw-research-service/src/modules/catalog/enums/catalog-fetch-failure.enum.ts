/** Why a catalogue read could not get a page: the site's own refusal (robots, policy, address) or anything else. */
export enum CatalogFetchFailure {
  REFUSED = 'REFUSED',
  UNREADABLE = 'UNREADABLE',
}
