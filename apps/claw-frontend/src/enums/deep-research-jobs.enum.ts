/** Where a person started a Deep research job (research-service `origin`). */
export enum DeepResearchJobOrigin {
  PAGE = 'PAGE',
  CHAT = 'CHAT',
}

/** What paid for a job. */
export enum DeepResearchJobBilling {
  INCLUDED = 'INCLUDED',
  PAID = 'PAID',
  EXEMPT = 'EXEMPT',
}

export enum DeepResearchJobSourceType {
  NEWS = 'NEWS',
  AGENCY = 'AGENCY',
  FORUM = 'FORUM',
  BLOG = 'BLOG',
  SOCIAL = 'SOCIAL',
  VIDEO = 'VIDEO',
  ACADEMIC = 'ACADEMIC',
  OFFICIAL = 'OFFICIAL',
  REFERENCE = 'REFERENCE',
  OTHER = 'OTHER',
}

/** How a source was read. */
export enum DeepResearchJobReadRoute {
  LIVE = 'LIVE',
  FEED = 'FEED',
  API = 'API',
  VENDOR = 'VENDOR',
  ARCHIVE = 'ARCHIVE',
  SNIPPET = 'SNIPPET',
}

/** Shown only when the job recorded where the claim comes from. */
export enum DeepResearchJobOwnership {
  STATE = 'STATE',
  MAINSTREAM = 'MAINSTREAM',
  INDEPENDENT = 'INDEPENDENT',
}

/** The columns the jobs table sorts by; the server accepts exactly these. */
export enum DeepResearchListSort {
  RELEVANCE = 'relevance',
  CREATED_AT = 'createdAt',
  STATUS = 'status',
  TITLE = 'title',
  DURATION = 'duration',
  SOURCES = 'sources',
  BILLING = 'billing',
  ORIGIN = 'origin',
}

/** What the "has a report" filter can say. */
export enum DeepResearchReportFilter {
  ANY = '',
  YES = 'true',
  NO = 'false',
}

/** The file a finished report is saved as. */
export enum DeepResearchExportFormat {
  MARKDOWN = 'md',
  PDF = 'pdf',
}
