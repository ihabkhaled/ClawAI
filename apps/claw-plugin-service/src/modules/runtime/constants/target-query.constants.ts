/** What a call reads of the install it targets. */
export const INSTALL_TARGET_COLUMNS = ['id', 'pluginId', 'status', 'settings'] as const;

export const TARGET_PERMISSION_COLUMNS = ['toolName', 'risk', 'permission', 'grantedRisk'] as const;

export const TARGET_INSTALL_TOOL_COLUMNS = [
  'name',
  'localName',
  'title',
  'description',
  'inputSchema',
  'riskLevel',
] as const;
