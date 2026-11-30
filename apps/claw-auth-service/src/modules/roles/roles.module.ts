import { Module } from '@nestjs/common';
import { RolesController } from './controllers/roles.controller';
import { RolesService } from './services/roles.service';
import { RolesRepository } from './repositories/roles.repository';
import { PermissionsSeederService } from './services/permissions-seeder.service';
import { RbacAuditService } from './services/rbac-audit.service';

@Module({
  controllers: [RolesController],
  providers: [RolesService, RolesRepository, PermissionsSeederService, RbacAuditService],
  exports: [RolesService, RolesRepository, PermissionsSeederService, RbacAuditService],
})
export class RolesModule {}
