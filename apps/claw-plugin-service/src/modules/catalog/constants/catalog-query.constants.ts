import { CatalogStatus } from '../../../common/enums/catalog-status.enum';

/** The equality half of "visible"; the repository adds "has a current version". */
export const VISIBLE_ENTRY_WHERE = {
  status: CatalogStatus.PUBLISHED,
  globallyEnabled: true,
};
