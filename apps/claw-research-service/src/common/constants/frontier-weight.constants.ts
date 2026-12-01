import { SourceClass } from '../../modules/validation/enums/source-class.enum';

/** Publisher classes the frontier follows and their weight; a class not listed is never followed. */
export const FRONTIER_CLASS_WEIGHTS: ReadonlyMap<SourceClass, number> = new Map([
  [SourceClass.OFFICIAL, 2],
  [SourceClass.ACADEMIC, 2],
  [SourceClass.REFERENCE, 1],
  [SourceClass.NEWS, 1],
  [SourceClass.TECHNICAL, 1],
  [SourceClass.WEB, 0],
]);
