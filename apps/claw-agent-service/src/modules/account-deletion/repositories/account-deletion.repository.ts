import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ACCOUNT_DELETION_BATCH_SIZE } from '../constants/account-deletion.constants';
import type {
  DeviceBatchCounts,
  PageableIds,
  RemainingCounts,
} from '../types/account-deletion.types';
import { drainInBatches } from '../utilities/drain-in-batches.utility';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One batch of the user's terminal command ids, so the service can forget their live output first. */
  async takeCommandIds(userId: string): Promise<string[]> {
    return this.ids(this.page(this.prisma.orm.public.TerminalCommand.where({ userId })));
  }

  async deleteCommands(userId: string, ids: string[]): Promise<number> {
    const removed = await this.prisma.orm.public.TerminalCommand.where({ userId })
      .where((command) => command.id.in(ids))
      .deleteAndCount();
    return removed;
  }

  /** One batch of the user's device ids, so the service can revoke their tokens first. */
  async takeDeviceIds(userId: string): Promise<string[]> {
    return this.ids(this.page(this.prisma.orm.public.Device.where({ userId })));
  }

  /** Devices with their refresh tokens, routines and routine secrets, children first. */
  async deleteDevices(userId: string, ids: string[]): Promise<DeviceBatchCounts> {
    const routineSecrets = await this.prisma.orm.public.RoutineSecret.where({ userId })
      .where((secret) => secret.routine.some((command) => command.deviceId.in(ids)))
      .deleteAndCount();
    const routines = await this.prisma.orm.public.ScheduledCommand.where({ userId })
      .where((command) => command.deviceId.in(ids))
      .deleteAndCount();
    const refreshTokens = await this.prisma.orm.public.RefreshToken.where((token) =>
      token.deviceId.in(ids),
    ).deleteAndCount();
    const devices = await this.prisma.orm.public.Device.where({ userId })
      .where((device) => device.id.in(ids))
      .deleteAndCount();
    return { devices, refreshTokens, routines, routineSecrets };
  }

  /**
   * Everything else the user owns, once commands and devices are gone: routines without a device,
   * sessions with their repos, file events and runner credentials, pairing and device-code
   * requests the user approved, capability invocations, recipes with their runs and steps,
   * activity memory, suggestions and marketplace listings and installs. Organizations are NOT
   * here: they need a hand-over of ownership (`OrganizationHandoverRepository`). Every lookup and
   * delete carries the user id from the event. Bounded batches, children first; a second run
   * finds nothing.
   */
  async deleteRemaining(userId: string): Promise<RemainingCounts> {
    const routineSecrets = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.RoutineSecret.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.RoutineSecret.where({ userId })
          .where((secret) => secret.id.in(ids))
          .deleteAndCount(),
    );
    const routines = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.ScheduledCommand.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.ScheduledCommand.where({ userId })
          .where((command) => command.id.in(ids))
          .deleteAndCount(),
    );
    const repos = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.LocalRepo.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.LocalRepo.where({ userId })
          .where((repo) => repo.id.in(ids))
          .deleteAndCount(),
    );
    const fileEvents = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.FileWatchEvent.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.FileWatchEvent.where({ userId })
          .where((event) => event.id.in(ids))
          .deleteAndCount(),
    );
    const runnerCredentials = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.RunnerCredential.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.RunnerCredential.where({ userId })
          .where((credential) => credential.id.in(ids))
          .deleteAndCount(),
    );
    const sessions = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.AgentSession.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.AgentSession.where({ userId })
          .where((session) => session.id.in(ids))
          .deleteAndCount(),
    );
    const pairingRequests = await drainInBatches(
      () =>
        this.ids(
          this.page(this.prisma.orm.public.PairingRequest.where({ approvedByUserId: userId })),
        ),
      (ids) =>
        this.prisma.orm.public.PairingRequest.where({ approvedByUserId: userId })
          .where((request) => request.id.in(ids))
          .deleteAndCount(),
    );
    const deviceCodeRequests = await drainInBatches(
      () =>
        this.ids(
          this.page(this.prisma.orm.public.DeviceCodeRequest.where({ approvedByUserId: userId })),
        ),
      (ids) =>
        this.prisma.orm.public.DeviceCodeRequest.where({ approvedByUserId: userId })
          .where((request) => request.id.in(ids))
          .deleteAndCount(),
    );
    const invocations = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.CapabilityInvocation.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.CapabilityInvocation.where({ userId })
          .where((invocation) => invocation.id.in(ids))
          .deleteAndCount(),
    );
    const reviewStamps = await drainInBatches(
      () =>
        this.ids(
          this.page(this.prisma.orm.public.CapabilityInvocation.where({ reviewedBy: userId })),
        ),
      (ids) =>
        this.prisma.orm.public.CapabilityInvocation.where({ reviewedBy: userId })
          .where((invocation) => invocation.id.in(ids))
          .updateAndCount({ reviewedBy: null }),
    );
    let recipeSteps = 0;
    const recipeRuns = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.RecipeRun.where({ userId }))),
      async (ids) => {
        const steps = await this.prisma.orm.public.RecipeRunStep.where((step) =>
          step.recipeRunId.in(ids),
        ).deleteAndCount();
        recipeSteps += steps;
        return this.prisma.orm.public.RecipeRun.where({ userId })
          .where((run) => run.id.in(ids))
          .deleteAndCount();
      },
    );
    const recipes = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.Recipe.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.Recipe.where({ userId })
          .where((recipe) => recipe.id.in(ids))
          .deleteAndCount(),
    );
    const activityEntries = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.ActivityMemoryEntry.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.ActivityMemoryEntry.where({ userId })
          .where((entry) => entry.id.in(ids))
          .deleteAndCount(),
    );
    const suggestions = await drainInBatches(
      () => this.ids(this.page(this.prisma.orm.public.AgentSuggestion.where({ userId }))),
      (ids) =>
        this.prisma.orm.public.AgentSuggestion.where({ userId })
          .where((suggestion) => suggestion.id.in(ids))
          .deleteAndCount(),
    );
    const installs = await this.deleteInstalls(userId);
    const listings = await drainInBatches(
      () =>
        this.ids(
          this.page(this.prisma.orm.public.MarketplaceListing.where({ publisherUserId: userId })),
        ),
      (ids) =>
        this.prisma.orm.public.MarketplaceListing.where({ publisherUserId: userId })
          .where((listing) => listing.id.in(ids))
          .deleteAndCount(),
    );
    return {
      routines,
      routineSecrets,
      sessions,
      repos,
      fileEvents,
      runnerCredentials,
      pairingRequests,
      deviceCodeRequests,
      invocations,
      reviewStamps,
      recipeSteps,
      recipeRuns,
      recipes,
      activityEntries,
      suggestions,
      listings,
      installs,
    };
  }

  /** The user's installs go, and each listing they installed counts one install fewer. */
  private async deleteInstalls(userId: string): Promise<number> {
    return drainInBatches(
      () =>
        this.prisma.orm.public.MarketplaceInstall.where({ userId })
          .select('id', 'listingId')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all(),
      async (rows) => {
        const removed = await this.prisma.orm.public.MarketplaceInstall.where({ userId })
          .where((install) => install.id.in(rows.map((row) => row.id)))
          .deleteAndCount();
        await this.prisma.orm.public.MarketplaceListing.where((listing) =>
          and(listing.id.in(rows.map((row) => row.listingId)), listing.installs.gt(0)),
        ).updateAndCount((listing, { fns }) => ({
          installs: fns.subtract(listing.installs, 1),
        }));
        return removed;
      },
    );
  }

  /** One batch of ids of the rows the query matches. */
  private page(query: PageableIds): PromiseLike<ReadonlyArray<{ id: string }>> {
    return query.select('id').limit(ACCOUNT_DELETION_BATCH_SIZE).all();
  }

  private async ids(rows: PromiseLike<ReadonlyArray<{ id: string }>>): Promise<string[]> {
    return (await rows).map((row) => row.id);
  }
}
