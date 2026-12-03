import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { AppConfig } from '../../../app/config/app.config';
import {
  CHAIN_ORPHAN_RUN_MAX_AGE_MS,
  CHAIN_ORPHAN_RUN_RECOVERY_CRON,
} from '../constants/chain-cadence.constants';
import { ChainRepository } from '../repositories/chain.repository';

/**
 * Phase 05 (scoped safety-net slice) — mirrors
 * OrphanSyncRecoveryManager exactly, applied to WorkspaceChainRun.
 *
 * ChainExecutorManager runs a chain inside this process and heartbeats the
 * run row, so a process crash (or a redeploy) mid-chain leaves a RUNNING row
 * that has gone silent. This sweeps those to FAILED so they don't block
 * forever and so ChainExecutorManager.resume() has a well-defined FAILED run
 * to resume from.
 */
@Injectable()
export class ChainOrphanRunRecoveryManager implements OnModuleInit {
  private readonly logger = new Logger(ChainOrphanRunRecoveryManager.name);
  private readonly enabled: boolean;

  constructor(private readonly chainRepo: ChainRepository) {
    const cfg = AppConfig.get();
    this.enabled = cfg.WORKSPACE_SCHEDULER_ENABLED;
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      const recovered = await this.sweep();
      if (recovered > 0) {
        this.logger.warn(`Startup orphan sweep recovered ${recovered} stuck RUNNING chain runs`);
      }
    } catch (error) {
      this.logger.error('Startup chain orphan sweep failed', this.formatError(error));
    }
  }

  @Cron(CHAIN_ORPHAN_RUN_RECOVERY_CRON, { name: 'workspace.chain.orphan_recovery' })
  async recover(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      const recovered = await this.sweep();
      if (recovered > 0) {
        this.logger.warn(`Chain orphan recovery swept ${recovered} stuck RUNNING chain runs`);
      }
    } catch (error) {
      this.logger.error('Chain orphan recovery failed', this.formatError(error));
    }
  }

  async sweep(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - CHAIN_ORPHAN_RUN_MAX_AGE_MS);
    return this.chainRepo.markOrphanedRunsAsFailed(
      cutoff,
      `Orphaned chain run recovered — no heartbeat for ${String(CHAIN_ORPHAN_RUN_MAX_AGE_MS)}ms`,
    );
  }

  private formatError(error: unknown): Record<string, unknown> {
    return error instanceof Error
      ? { message: error.message, name: error.name }
      : { error: String(error) };
  }
}
