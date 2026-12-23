import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import {
  PLATFORM_CANDIDATES_PATH,
  PLATFORM_CANDIDATES_TIMEOUT_MS,
  PLATFORM_CONNECT_CREATE_TIMEOUT_MS,
  PLATFORM_CONNECT_PATH,
  PLATFORM_CONNECT_WAIT_HOP_MS,
} from '../constants/plugin-tools.constants';
import { PluginConnectState } from '../enums/plugin-connect-state.enum';
import type {
  PlatformCandidates,
  PlatformCandidatesRequest,
  PluginConnectCard,
  PluginConnectCreateRequest,
  PluginConnectCreateResult,
  PluginConnectWaitRequest,
  PluginConnectWaitResult,
} from '../types/plugin-connect.types';
import { PluginConnectPort } from './plugin-connect.port';

// invariant(security): the ceiling of plugin-service's connections.maxCandidates setting (200); an answer with more is malformed and refused whole.
const MAX_CANDIDATES_ACCEPTED = 200;

const candidateSchema = z.object({
  slug: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  summary: z.string().max(240).default(''),
  iconKey: z.string().max(64).default(''),
  category: z.string().max(64).default(''),
  authKind: z.string().max(32).default('NONE'),
  connected: z.boolean(),
  installId: z.string().min(1).max(64).nullish(),
});

const candidatesSchema = z.object({
  candidates: z.array(candidateSchema).max(MAX_CANDIDATES_ACCEPTED).default([]),
  maxPerTurn: z.number().int().min(1).max(5).default(3),
  requestTtlMs: z.number().int().positive().default(600_000),
});

const optionsSchema = z
  .object({ connect: z.boolean(), notNow: z.boolean(), neverSuggest: z.boolean() })
  .default({ connect: true, notNow: true, neverSuggest: true });

const viewSchema = z.object({
  id: z.string().uuid(),
  slug: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  iconKey: z.string().max(64).default(''),
  authKind: z.string().max(32).default('NONE'),
  reason: z.string().max(40).default(''),
  status: z.nativeEnum(PluginConnectState),
  installId: z.string().min(1).max(64).nullish(),
  expiresAt: z.string().max(40),
  options: optionsSchema,
});

const createSchema = z.object({
  state: z.nativeEnum(PluginConnectState),
  request: viewSchema.nullable(),
  installId: z.string().min(1).max(64).nullish(),
});

// A refusal that means "do not ask the user": already decided no, plan or switch off, nothing to connect.
const REFUSALS_THAT_SKIP = new Set([403, 404, 409]);

/**
 * The HTTP adapter for {@link PluginConnectPort}: plugin-service's internal routes, called with the service
 * credential and the owner's user id in the body. Every answer is parsed against a schema; nothing from the
 * body is trusted blindly.
 */
@Injectable()
export class PluginConnectClient extends PluginConnectPort {
  private readonly logger = new Logger(PluginConnectClient.name);

  async candidates(request: PlatformCandidatesRequest): Promise<PlatformCandidates> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().PLUGIN_SERVICE_URL}${PLATFORM_CANDIDATES_PATH}`,
      method: HttpMethod.POST,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: {
        userId: request.userId,
        ...(request.conversationId === undefined ? {} : { conversationId: request.conversationId }),
      },
      timeoutMs: PLATFORM_CANDIDATES_TIMEOUT_MS,
    });
    const parsed = candidatesSchema.safeParse(response.data);
    if (!response.ok || !parsed.success) {
      this.logger.warn(`candidates answered ${String(response.status)} without a usable list`);
      throw new Error('platform candidates failed');
    }
    return {
      maxPerTurn: parsed.data.maxPerTurn,
      requestTtlMs: parsed.data.requestTtlMs,
      candidates: parsed.data.candidates.map((candidate) => ({
        ...candidate,
        installId: candidate.installId ?? undefined,
      })),
    };
  }

  async create(request: PluginConnectCreateRequest): Promise<PluginConnectCreateResult> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().PLUGIN_SERVICE_URL}${PLATFORM_CONNECT_PATH}`,
      method: HttpMethod.POST,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: {
        userId: request.userId,
        slug: request.slug,
        conversationId: request.conversationId,
        surface: request.surface.toLowerCase(),
        ...(request.messageId === undefined || request.messageId === ''
          ? {}
          : { messageId: request.messageId }),
      },
      timeoutMs: PLATFORM_CONNECT_CREATE_TIMEOUT_MS,
    });
    if (REFUSALS_THAT_SKIP.has(response.status)) return { kind: 'SKIPPED' };
    const parsed = createSchema.safeParse(response.data);
    if (!response.ok || !parsed.success) {
      this.logger.warn(`create answered ${String(response.status)} without a usable card`);
      throw new Error('connect request failed');
    }
    const view = parsed.data.request;
    if (view === null) {
      return parsed.data.state === PluginConnectState.CONNECTED
        ? { kind: 'CONNECTED', installId: parsed.data.installId ?? undefined }
        : { kind: 'SKIPPED' };
    }
    const card: PluginConnectCard = {
      requestId: view.id,
      slug: view.slug,
      name: view.name,
      iconKey: view.iconKey,
      authKind: view.authKind,
      reason: view.reason,
      expiresAt: view.expiresAt,
      options: view.options,
    };
    return view.status === PluginConnectState.CONNECTED
      ? { kind: 'CONNECTED', installId: view.installId ?? undefined }
      : { kind: 'CARD', card };
  }

  async wait(request: PluginConnectWaitRequest): Promise<PluginConnectWaitResult> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().PLUGIN_SERVICE_URL}${PLATFORM_CONNECT_PATH}/${encodeURIComponent(request.requestId)}/wait`,
      method: HttpMethod.POST,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { userId: request.userId, waitMs: request.waitMs },
      timeoutMs: request.waitMs + PLATFORM_CONNECT_WAIT_HOP_MS,
    });
    const parsed = viewSchema.safeParse(response.data);
    if (!response.ok || !parsed.success) {
      this.logger.warn(`connect wait answered ${String(response.status)} without a usable status`);
      throw new Error('connect wait failed');
    }
    return { state: parsed.data.status, installId: parsed.data.installId ?? undefined };
  }
}
