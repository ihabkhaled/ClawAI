export type TokenCarrier = {
  headers?: { authorization?: string };
  query?: Record<string, unknown>;
};
