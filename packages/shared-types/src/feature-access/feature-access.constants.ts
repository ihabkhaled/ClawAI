import { Permission } from '../enums/permission.enum';
import { ProductFeature } from './product-feature.enum';

/** The role permission each product feature needs. */
export const PRODUCT_FEATURE_PERMISSION: Readonly<Record<ProductFeature, Permission>> = {
  [ProductFeature.LIVE_VIDEOS]: Permission.LIVE_USE,
  [ProductFeature.HIGHLIGHTS]: Permission.HIGHLIGHTS_USE,
  [ProductFeature.THREAD_GENERATION]: Permission.THREAD_GENERATION_USE,
};
