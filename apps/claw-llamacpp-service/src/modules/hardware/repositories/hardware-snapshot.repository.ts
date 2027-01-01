import { Injectable, Logger } from '@nestjs/common';
import type { JsonValue } from '@prisma/orm-postgres/contract-builder';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type GpuBackend } from '../../../common/enums';
import { type HardwareSnapshot } from '../types/hardware.types';

@Injectable()
export class HardwareSnapshotRepository {
  private readonly logger = new Logger(HardwareSnapshotRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async insert(snapshot: HardwareSnapshot): Promise<void> {
    this.logger.debug(`insert: capturedAt=${snapshot.capturedAt.toISOString()}`);
    await this.prisma.orm.public.HardwareSnapshot.create({
      totalRamGb: snapshot.totalRamGb,
      freeRamGb: snapshot.freeRamGb,
      totalDiskGb: snapshot.totalDiskGb,
      freeDiskGb: snapshot.freeDiskGb,
      cpuCores: snapshot.cpuCores,
      platform: snapshot.platform,
      gpus: snapshot.gpus as unknown as JsonValue,
      gpuBackend: snapshot.gpuBackend,
      capturedAt: snapshot.capturedAt,
    });
  }

  async findLatest(): Promise<HardwareSnapshot | null> {
    const row = await this.prisma.orm.public.HardwareSnapshot.orderBy((snapshot) =>
      snapshot.capturedAt.desc(),
    ).first();
    if (!row) {
      return null;
    }
    return {
      totalRamGb: row.totalRamGb,
      freeRamGb: row.freeRamGb,
      totalDiskGb: row.totalDiskGb,
      freeDiskGb: row.freeDiskGb,
      cpuCores: row.cpuCores,
      platform: row.platform,
      gpus: row.gpus as unknown as HardwareSnapshot['gpus'],
      gpuBackend: row.gpuBackend as GpuBackend,
      capturedAt: row.capturedAt,
    };
  }

  async pruneOlderThan(keep: number): Promise<void> {
    const rows = await this.prisma.orm.public.HardwareSnapshot.select('id')
      .orderBy((snapshot) => snapshot.capturedAt.desc())
      .offset(keep)
      .all();
    if (rows.length === 0) {
      return;
    }
    await this.prisma.orm.public.HardwareSnapshot.where((snapshot) =>
      snapshot.id.in(rows.map((r) => r.id)),
    ).deleteAndCount();
  }
}
