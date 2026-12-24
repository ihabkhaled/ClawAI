export type VendorServerToolVendor = 'OPENAI' | 'GROK';

export type VendorSearchContextSize = 'low' | 'medium' | 'high';

export type VendorWebSearchSpec = {
  maxCalls: number;
  contextSize?: VendorSearchContextSize;
  allowedDomains?: readonly string[];
  blockedDomains?: readonly string[];
};

export type VendorCodeExecutionSpec = {
  maxCalls: number;
};

// What the caller switched on for one turn. Both absent means no vendor tool.
export type VendorServerToolsSpec = {
  webSearch?: VendorWebSearchSpec;
  codeExecution?: VendorCodeExecutionSpec;
};

export type VendorServerTools = {
  vendor: VendorServerToolVendor;
  spec: VendorServerToolsSpec;
};

export type VendorWebSearchTool = {
  type: 'web_search';
  search_context_size?: VendorSearchContextSize;
  filters?: {
    allowed_domains?: string[];
    blocked_domains?: string[];
    excluded_domains?: string[];
  };
};

export type VendorCodeTool = {
  type: 'code_interpreter';
  container?: { type: 'auto'; memory_limit?: '1g' };
};

export type VendorServerToolEntry = VendorWebSearchTool | VendorCodeTool;

export type VendorServerToolSource = {
  url: string;
  title: string;
};

// Units the vendor ran, counted from the reply's output items, for metering and "show sources".
export type VendorServerToolUsage = {
  web_search_calls: number;
  code_execution_calls: number;
  sources: VendorServerToolSource[];
};
