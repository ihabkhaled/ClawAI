/**
 * The injectable boundary between this module's decision logic and real
 * infra (fail2ban, the API-key store, ...). Every method here corresponds
 * 1:1 to one {@link AutoActionType} and its undo — there is no generic
 * "run this command" method, by design (see `action-catalog.ts`).
 *
 * Unit tests must never import or construct a real backend; they use
 * `InMemoryAutoActionBackend` (or their own mock satisfying this interface)
 * instead. Wiring a real implementation (shelling out to fail2ban-client,
 * calling the connector-service/auth-service API to disable a key, ...) is
 * infra work for whoever lands this service's real integrations — it does
 * not belong in this decision-logic module.
 */
export interface AutoActionBackend {
  /** Adds a fail2ban rule rate-limiting `sourceIp`. Idempotent. */
  rateLimitSourceIp(sourceIp: string): Promise<void>;
  /** Undo for {@link rateLimitSourceIp}: removes the fail2ban rule for `sourceIp`. */
  removeSourceIpRateLimit(sourceIp: string): Promise<void>;

  /** Disables the API key identified by `apiKeyId`. Idempotent. */
  disableApiKey(apiKeyId: string): Promise<void>;
  /** Undo for {@link disableApiKey}: re-enables the API key. */
  enableApiKey(apiKeyId: string): Promise<void>;
}

/**
 * Safe-by-construction default: throws on every call. Using this as the
 * backend means "no real infra is wired", which is exactly what any code
 * path that forgot to inject a real (or fake, in tests) backend should get
 * — a loud failure, never a silent no-op that could be mistaken for success
 * and never an accidental real call.
 */
export class UnimplementedAutoActionBackend implements AutoActionBackend {
  rateLimitSourceIp(): Promise<void> {
    return Promise.reject(
      new Error('AutoActionBackend.rateLimitSourceIp is not wired to real infra.'),
    );
  }

  removeSourceIpRateLimit(): Promise<void> {
    return Promise.reject(
      new Error('AutoActionBackend.removeSourceIpRateLimit is not wired to real infra.'),
    );
  }

  disableApiKey(): Promise<void> {
    return Promise.reject(new Error('AutoActionBackend.disableApiKey is not wired to real infra.'));
  }

  enableApiKey(): Promise<void> {
    return Promise.reject(new Error('AutoActionBackend.enableApiKey is not wired to real infra.'));
  }
}

/**
 * In-memory test double. Records every call so tests can assert on exactly
 * what would have hit real infra, without ever touching it.
 */
export class InMemoryAutoActionBackend implements AutoActionBackend {
  readonly calls: Array<
    | { method: 'rateLimitSourceIp'; sourceIp: string }
    | { method: 'removeSourceIpRateLimit'; sourceIp: string }
    | { method: 'disableApiKey'; apiKeyId: string }
    | { method: 'enableApiKey'; apiKeyId: string }
  > = [];

  /** Set of sourceIp/apiKeyId values currently "active" (rate-limited / disabled), for assertions. */
  readonly rateLimitedIps = new Set<string>();
  readonly disabledApiKeys = new Set<string>();

  async rateLimitSourceIp(sourceIp: string): Promise<void> {
    this.calls.push({ method: 'rateLimitSourceIp', sourceIp });
    this.rateLimitedIps.add(sourceIp);
  }

  async removeSourceIpRateLimit(sourceIp: string): Promise<void> {
    this.calls.push({ method: 'removeSourceIpRateLimit', sourceIp });
    this.rateLimitedIps.delete(sourceIp);
  }

  async disableApiKey(apiKeyId: string): Promise<void> {
    this.calls.push({ method: 'disableApiKey', apiKeyId });
    this.disabledApiKeys.add(apiKeyId);
  }

  async enableApiKey(apiKeyId: string): Promise<void> {
    this.calls.push({ method: 'enableApiKey', apiKeyId });
    this.disabledApiKeys.delete(apiKeyId);
  }
}
