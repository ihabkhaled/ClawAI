// ---- RabbitMQ ----

export const EXCHANGE_NAME = 'claw.events';
export const RABBITMQ_QUEUE_PREFIX = 'claw';

// ---- Service Ports ----

export const AUTH_SERVICE_PORT = 4001;
export const CHAT_SERVICE_PORT = 4002;
export const CONNECTOR_SERVICE_PORT = 4003;
export const ROUTING_SERVICE_PORT = 4004;
export const MEMORY_SERVICE_PORT = 4005;
export const FILE_SERVICE_PORT = 4006;
export const AUDIT_SERVICE_PORT = 4007;
export const OLLAMA_SERVICE_PORT = 4008;
export const HEALTH_SERVICE_PORT = 4009;
export const IMAGE_SERVICE_PORT = 4012;
export const FILE_GENERATION_SERVICE_PORT = 4013;
export const WORKSPACE_SERVICE_PORT = 4014;
export const AGENT_SERVICE_PORT = 4015;
export const RESEARCH_SERVICE_PORT = 4016;
export const LLAMACPP_SERVICE_PORT = 4017;
export const PAYMENT_SERVICE_PORT = 4018;
export const THREADS_SERVICE_PORT = 4019;
export const THREAD_GENERATION_SERVICE_PORT = 4020;
export const PLUGIN_SERVICE_PORT = 4021;
export const LIVE_SERVICE_PORT = 4022;
/** 4023 is the convert worker's (never published, not a Nest service), so the next service port is 4024. */
export const INCIDENT_SERVICE_PORT = 4024;
/** Deliberately not `*_SERVICE_PORT`: it sits outside the 4001-4024 range of the Nest services.
 * Plain HTTP on the internal network only; its admin API is the one nginx path /api/v1/admin/watchdog/* (ADR-274). */
export const SECURITY_WATCHDOG_HTTP_PORT = 4100;

// ---- Service Names ----

export const AUTH_SERVICE = 'auth-service';
export const CHAT_SERVICE = 'chat-service';
export const CONNECTOR_SERVICE = 'connector-service';
export const ROUTING_SERVICE = 'routing-service';
export const MEMORY_SERVICE = 'memory-service';
export const FILE_SERVICE = 'file-service';
export const AUDIT_SERVICE = 'audit-service';
export const OLLAMA_SERVICE = 'ollama-service';
export const HEALTH_SERVICE = 'health-service';
export const IMAGE_SERVICE = 'image-service';
export const FILE_GENERATION_SERVICE = 'file-generation-service';
export const WORKSPACE_SERVICE = 'workspace-service';
export const AGENT_SERVICE = 'agent-service';
export const RESEARCH_SERVICE = 'research-service';
export const LLAMACPP_SERVICE = 'llamacpp-service';
export const PAYMENT_SERVICE = 'payment-service';
export const THREADS_SERVICE = 'threads-service';
export const THREAD_GENERATION_SERVICE = 'thread-generation-service';
export const PLUGIN_SERVICE = 'plugin-service';
export const LIVE_SERVICE = 'live-service';
export const INCIDENT_SERVICE = 'incident-service';
export const SECURITY_WATCHDOG_SERVICE = 'security-watchdog';

// ---- API ----

export const API_PREFIX = 'api/v1';

// ---- Pagination Defaults ----

export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// ---- HTTP Defaults (used by @claw/shared-utilities http-client) ----

export const DEFAULT_HTTP_TIMEOUT = 30_000;
export const LONG_HTTP_TIMEOUT = 120_000;

// ---- JWT (used by @claw/shared-utilities jwt-verifier) ----

export const JWT_ALGORITHM = 'HS256' as const;
export const USER_JWT_ISSUER = 'claw-auth-service' as const;
export const USER_JWT_AUDIENCE = 'claw-user-api' as const;
export const USER_TOKEN_KIND = 'user' as const;

export * from './runtime-progress-events.constants';
export * from './research-progress.constants';
export * from './billing.constants';
export * from './payg-credit.constants';
export * from './router-trace-events.constants';
export * from './feedback.constants';
export * from './display-currency.constants';
export * from './country-currency.constants';
export * from './timezone-country.constants';
export * from './session-revocation.constants';
export * from './tts-voice.constants';
export * from './device-token.constants';
export * from './legal.constants';
