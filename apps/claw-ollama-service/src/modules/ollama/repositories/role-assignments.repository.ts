import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type LocalModelRole, type LocalModelRoleAssignment } from '../../../generated/prisma';
import { type CreateRoleAssignmentData } from '../types/ollama.types';

@Injectable()
export class RoleAssignmentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateRoleAssignmentData): Promise<LocalModelRoleAssignment> {
    return this.prisma.orm.public.LocalModelRoleAssignment.create(data);
  }

  async findActiveByRole(role: LocalModelRole): Promise<LocalModelRoleAssignment | null> {
    return this.prisma.orm.public.LocalModelRoleAssignment.where({ role, isActive: true })
      .include('model')
      .first();
  }

  async deactivateByRole(role: LocalModelRole): Promise<void> {
    await this.prisma.orm.public.LocalModelRoleAssignment.where({
      role,
      isActive: true,
    }).updateAndCount({ isActive: false });
  }

  async findByModelId(modelId: string): Promise<LocalModelRoleAssignment[]> {
    return this.prisma.orm.public.LocalModelRoleAssignment.where({ modelId }).all();
  }

  async delete(id: string): Promise<LocalModelRoleAssignment> {
    return this.prisma.orm.public.LocalModelRoleAssignment.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'LocalModelRoleAssignment'));
  }
}
