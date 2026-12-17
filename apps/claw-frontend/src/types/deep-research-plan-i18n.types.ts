/** The plan line and the admin plan fields of Deep research (13 languages, locales/deep-research-plan). */
export type DeepResearchPlanTranslation = {
  line: {
    /** {count} jobs a month. */
    limited: string;
    /** {count} jobs a month, then {price} each. */
    limitedWithPrice: string;
    unlimited: string;
  };
  admin: {
    jobsPerMonth: string;
    jobSize: string;
    sizeStandard: string;
    sizeLarge: string;
    help: string;
    jobsInvalid: string;
  };
};
