/**
 * How long the user wants the report (plan N1). FULL is the plan size's length (a registry setting); SMALL is the
 * shorter one the user picks, before the job starts, when their remaining AI allowance cannot fit the full one.
 */
export enum DeepResearchReportLength {
  FULL = 'FULL',
  SMALL = 'SMALL',
}
