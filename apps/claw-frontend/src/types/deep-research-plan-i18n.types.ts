/** The plan line and the admin plan fields of Deep research (13 languages, locales/deep-research-plan). */
export type DeepResearchPlanTranslation = {
  line: {
    credit: string;
    creditKept: string;
    creditKeptForever: string;
    /** {count} jobs a month. */
    limited: string;
    /** {count} jobs a month, then {price} each. */
    limitedWithPrice: string;
    unlimited: string;
  };
  admin: {
    startAllowed: string;
    startAllowedHelp: string;
    retentionDays: string;
    retentionHelp: string;
    retentionForever: string;
    retentionInvalid: string;
    jobsPerMonth: string;
    maxCostPerJob: string;
    maxCostHelp: string;
    maxCostInvalid: string;
    jobSize: string;
    sizeStandard: string;
    sizeLarge: string;
    help: string;
    jobsInvalid: string;
    /** The price of a job above the monthly count on this plan, in dollars. */
    priceLabel: string;
    pricePlaceholder: string;
    priceHelp: string;
    priceInvalid: string;
    /** {searches} {pages} {minutes}: what the selected size allows today. */
    sizeMeans: string;
    /** Shown when the live numbers cannot be read. */
    sizeMeansUnknown: string;
  };
};
