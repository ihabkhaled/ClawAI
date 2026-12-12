import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ACCOUNT_DELETION_BATCH_SIZE } from '../constants/account-deletion.constants';
import type { DeviceBatchCounts, RemainingCounts } from '../types/account-deletion.types';
import { drainInBatches } from '../utilities/drain-in-batches.utility';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One batch of the user's terminal command ids, so the service can forget their live output first. */
  async takeCommandIds(userId: string): Promise<string[]> {
    return this.ids(this.prisma.terminalCommand.findMany({ where: { userId }, ...this.page() }));
  }

  async deleteCommands(userId: string, ids: string[]): Promise<number> {
    const removed = await this.prisma.terminalCommand.deleteMany({
      where: { id: { in: ids }, userId },
    });
    return removed.count;
  }

  /** One batch of the user's device ids, so the service can revoke their tokens first. */
  async takeDeviceIds(userId: string): Promise<string[]> {
    return this.ids(this.prisma.device.findMany({ where: { userId }, ...this.page() }));
  }

  /** Devices with their refresh tokens, routines and routine secrets, children first. */
  async deleteDevices(userId: string, ids: string[]): Promise<DeviceBatchCounts> {
    const routineSecrets = await this.prisma.routineSecret.deleteMany({
      where: { userId, routine: { deviceId: { in: ids } } },
    });
    const routines = await this.prisma.scheduledCommand.deleteMany({
      where: { userId, deviceId: { in: ids } },
    });
    const refreshTokens = await this.prisma.refreshToken.deleteMany({
      where: { deviceId: { in: ids } },
    });
    const devices = await this.prisma.device.deleteMany({ where: { id: { in: ids }, userId } });
    return {
      devices: devices.count,
      refreshTokens: refreshTokens.count,
      routines: routines.count,
      routineSecrets: routineSecrets.count,
    };
  }

  /**
   * Everything else the user owns, once commands and devices are gone: routines without a device,
   * sessions with their repos, file events and runner credentials, pairing and device-code
   * requests the user approved, capability invocations, recipes with their runs and steps,
   * activity memory, suggestions, marketplace listings and installs, and organizations. Every
   * lookup and delete carries the user id from the event. Bounded batches, children first; a
   * second run finds nothing.
   */
  async deleteRemaining(userId: string): Promise<RemainingCounts> {
    const routineSecrets = await drainInBatches(
      () => this.ids(this.prisma.routineSecret.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.routineSecret.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const routines = await drainInBatches(
      () => this.ids(this.prisma.scheduledCommand.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.scheduledCommand.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const repos = await drainInBatches(
      () => this.ids(this.prisma.localRepo.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.localRepo.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const fileEvents = await drainInBatches(
      () => this.ids(this.prisma.fileWatchEvent.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.fileWatchEvent.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const runnerCredentials = await drainInBatches(
      () => this.ids(this.prisma.runnerCredential.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.runnerCredential.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const sessions = await drainInBatches(
      () => this.ids(this.prisma.agentSession.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.agentSession.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const pairingRequests = await drainInBatches(
      () =>
        this.ids(
          this.prisma.pairingRequest.findMany({
            where: { approvedByUserId: userId },
            ...this.page(),
          }),
        ),
      (ids) =>
        this.prisma.pairingRequest.deleteMany({
          where: { id: { in: ids }, approvedByUserId: userId },
        }),
    );
    const deviceCodeRequests = await drainInBatches(
      () =>
        this.ids(
          this.prisma.deviceCodeRequest.findMany({
            where: { approvedByUserId: userId },
            ...this.page(),
          }),
        ),
      (ids) =>
        this.prisma.deviceCodeRequest.deleteMany({
          where: { id: { in: ids }, approvedByUserId: userId },
        }),
    );
    const invocations = await drainInBatches(
      () =>
        this.ids(this.prisma.capabilityInvocation.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.capabilityInvocation.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const reviewStamps = await drainInBatches(
      () =>
        this.ids(
          this.prisma.capabilityInvocation.findMany({
            where: { reviewedBy: userId },
            ...this.page(),
          }),
        ),
      (ids) =>
        this.prisma.capabilityInvocation.updateMany({
          where: { id: { in: ids }, reviewedBy: userId },
          data: { reviewedBy: null },
        }),
    );
    const recipeSteps = { count: 0 };
    const recipeRuns = await drainInBatches(
      () => this.ids(this.prisma.recipeRun.findMany({ where: { userId }, ...this.page() })),
      async (ids) => {
        const steps = await this.prisma.recipeRunStep.deleteMany({
          where: { recipeRunId: { in: ids } },
        });
        recipeSteps.count += steps.count;
        return this.prisma.recipeRun.deleteMany({ where: { id: { in: ids }, userId } });
      },
    );
    const recipes = await drainInBatches(
      () => this.ids(this.prisma.recipe.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.recipe.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const activityEntries = await drainInBatches(
      () =>
        this.ids(this.prisma.activityMemoryEntry.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.activityMemoryEntry.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const suggestions = await drainInBatches(
      () => this.ids(this.prisma.agentSuggestion.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.agentSuggestion.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const installs = await this.deleteInstalls(userId);
    const listings = await drainInBatches(
      () =>
        this.ids(
          this.prisma.marketplaceListing.findMany({
            where: { publisherUserId: userId },
            ...this.page(),
          }),
        ),
      (ids) =>
        this.prisma.marketplaceListing.deleteMany({
          where: { id: { in: ids }, publisherUserId: userId },
        }),
    );
    const organizations = await this.deleteSoleOrganizations(userId);
    const memberships = await drainInBatches(
      () =>
        this.ids(this.prisma.organizationMember.findMany({ where: { userId }, ...this.page() })),
      (ids) => this.prisma.organizationMember.deleteMany({ where: { id: { in: ids }, userId } }),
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
      recipeSteps: recipeSteps.count,
      recipeRuns,
      recipes,
      activityEntries,
      suggestions,
      listings,
      installs,
      organizations: organizations.organizations,
      organizationPolicies: organizations.policies,
      memberships,
    };
  }

  /** The user's installs go, and each listing they installed counts one install fewer. */
  private async deleteInstalls(userId: string): Promise<number> {
    return drainInBatches(
      () =>
        this.prisma.marketplaceInstall.findMany({
          where: { userId },
          select: { id: true, listingId: true },
          take: ACCOUNT_DELETION_BATCH_SIZE,
        }),
      async (rows) => {
        const removed = await this.prisma.marketplaceInstall.deleteMany({
          where: { id: { in: rows.map((row) => row.id) }, userId },
        });
        await this.prisma.marketplaceListing.updateMany({
          where: { id: { in: rows.map((row) => row.listingId) }, installs: { gt: 0 } },
          data: { installs: { decrement: 1 } },
        });
        return removed;
      },
    );
  }

  /**
   * An organization the user is the ONLY member of goes, with its policy, members and access
   * policies. One that has other members stays: their data is not the user's to take, and only
   * the user's own membership is removed afterwards. The delete itself re-checks "no other
   * member", so someone joining in between keeps the organization.
   */
  private async deleteSoleOrganizations(
    userId: string,
  ): Promise<{ organizations: number; policies: number }> {
    const alone = {
      members: { some: { userId }, none: { userId: { not: userId } } },
    };
    let policies = 0;
    const organizations = await drainInBatches(
      () => this.ids(this.prisma.organization.findMany({ where: alone, ...this.page() })),
      async (ids) => {
        const removed = await this.prisma.organization.deleteMany({
          where: { id: { in: ids }, ...alone },
        });
        const kept = await this.ids(
          this.prisma.organization.findMany({ where: { id: { in: ids } }, select: { id: true } }),
        );
        const gone = ids.filter((id) => !kept.includes(id));
        const removedPolicies = await this.prisma.accessPolicy.deleteMany({
          where: { orgId: { in: gone } },
        });
        policies += removedPolicies.count;
        return removed;
      },
    );
    return { organizations, policies };
  }

  private page(): { select: { id: true }; take: number } {
    return { select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE };
  }

  private async ids(rows: Promise<Array<{ id: string }>>): Promise<string[]> {
    return (await rows).map((row) => row.id);
  }
}
