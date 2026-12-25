import { type ModelCostRepository } from '../repositories/model-cost.repository';

export type PreloadedCostReads = Pick<
  ModelCostRepository,
  'findActive' | 'findActiveForProvider' | 'findMostExpensiveForProvider'
>;
