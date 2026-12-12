import { Module } from '@nestjs/common';
import { UsersController } from './controllers/users.controller';
import { UsersInternalController } from './controllers/users-internal.controller';
import { UsersService } from './services/users.service';
import { UsersRepository } from './repositories/users.repository';
import { UserRoleRepository } from './repositories/user-role.repository';
import { AbuseDefenseModule } from '../abuse-defense/abuse-defense.module';
import { AuthModule } from '../auth/auth.module';
import { RolesModule } from '../roles/roles.module';
import { PlansModule } from '../plans/plans.module';
import { UserDeletionOutboxRepository } from './repositories/user-deletion-outbox.repository';
import { UserErasureRepository } from './repositories/user-erasure.repository';
import { UserRedisPurgeService } from './services/user-redis-purge.service';
import { UserDeletionOutboxPublisher } from './services/user-deletion-outbox.publisher';
import { UserAdminActionsService } from './services/user-admin-actions.service';
import { PasswordChangeMarkerService } from './services/password-change-marker.service';
import { AccountStandingService } from './services/account-standing.service';

@Module({
  // Roles and plans are imported for one reason each: the role audit trail, and the
  // signup plan an administrator-created account gets like a self-registered one. PlansRepository is used rather
  // than PlansService because PlansService now depends on UsersService for the
  // super-administrator target check, and the pair would form a cycle.
  imports: [AuthModule, RolesModule, PlansModule, AbuseDefenseModule],
  controllers: [UsersController, UsersInternalController],
  providers: [
    UsersService,
    UserAdminActionsService,
    PasswordChangeMarkerService,
    AccountStandingService,
    UsersRepository,
    UserRoleRepository,
    UserDeletionOutboxRepository,
    UserErasureRepository,
    UserRedisPurgeService,
    UserDeletionOutboxPublisher,
  ],
  exports: [UsersService],
})
export class UsersModule {}
