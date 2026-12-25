/**
 * Platform connections in chat and on the connections page (plugin-connect-translations.ts): the
 * "connect first" card, the read/change wording of the consent card, the connections page, the
 * landing page after a sign-in, the + menu and Settings entries, and the admin app setup.
 * `{value}` is a platform name, a tool title, a count or a time; `{checked}`, `{published}` and
 * `{notReady}` are numbers in the publish result.
 */
export type PluginConnectLocaleTranslation = {
  card: {
    title: string;
    connect: string;
    notNow: string;
    neverSuggest: string;
    timeLeft: string;
    opening: string;
    waiting: string;
    connected: string;
    finished: string;
    expired: string;
    openAgain: string;
    cancel: string;
    privacy: string;
    error: string;
    listLabel: string;
  };
  reason: { needsAccount: string; general: string };
  consent: { readTitle: string; changeTitle: string; deleteTitle: string };
  connections: {
    nav: string;
    title: string;
    description: string;
    loading: string;
    errorTitle: string;
    errorDescription: string;
    emptyTitle: string;
    emptyDescription: string;
    emptyFilteredTitle: string;
    emptyFilteredDescription: string;
    searchLabel: string;
    showLabel: string;
    showAll: string;
    showConnected: string;
    connected: string;
    notConnected: string;
    needsAdminSetup: string;
    setUpApp: string;
    signedInAs: string;
    toolsSummary: string;
    allReads: string;
    allChanges: string;
    deleteAlwaysAsks: string;
    toolPermission: string;
    permission: { ask: string; always: string; never: string };
    connect: string;
    connectTo: string;
    disconnect: string;
    disconnectFrom: string;
    disconnectTitle: string;
    disconnectBody: string;
    disconnectYes: string;
    cancel: string;
    signInOpened: string;
    finishOnPage: string;
    errors: {
      generic: string;
      notFound: string;
      needsAdminSetup: string;
      scopeNotAllowed: string;
    };
  };
  landing: {
    connectedTitle: string;
    failedTitle: string;
    closeHint: string;
    failedHint: string;
    backToChat: string;
    manage: string;
  };
  menu: { label: string; hint: string };
  settings: { title: string; description: string; open: string };
  admin: {
    tab: string;
    callbackLabel: string;
    callbackHelp: string;
    appsTitle: string;
    addApp: string;
    noApps: string;
    loadFailed: string;
    noPlatforms: string;
    secretStored: string;
    noSecret: string;
    edit: string;
    delete: string;
    editApp: string;
    deleteApp: string;
    addTitle: string;
    editTitle: string;
    dialogHelp: string;
    fields: {
      name: string;
      nameHelp: string;
      clientId: string;
      clientSecret: string;
      secretStoredPlaceholder: string;
      secretHelp: string;
      tokenMethod: string;
      slugs: string;
      slugsHelp: string;
      extraParams: string;
      extraParamsHelp: string;
      scopeSeparator: string;
      usePkce: string;
    };
    method: { post: string; basic: string; none: string };
    save: string;
    saving: string;
    deleteTitle: string;
    deleteBody: string;
    deleteYes: string;
    platformsTitle: string;
    platformsLabel: string;
    needsApp: string;
    ready: string;
    publishReady: string;
    publishPickLabel: string;
    pickedCount: string;
    noDrafts: string;
    publishing: string;
    publishHelp: string;
    publishResult: string;
    publishRemaining: string;
    publishFailed: string;
    errors: {
      generic: string;
      notFound: string;
      slugTaken: string;
      secretRequired: string;
      urlBlocked: string;
      name: string;
      clientId: string;
      secretTooLong: string;
      separator: string;
      params: string;
      slugs: string;
    };
    toast: { saved: string; deleted: string };
  };
};
