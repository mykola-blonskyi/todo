import { Int, Mutation, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { User } from '../users/user.model';
import { UsersService } from '../users/users.service';
import { CurrentUser } from '../identity/current-user.decorator';
import type { Identity } from '../identity/identity.types';
import { NotForDemo } from '../identity/demo-identity';
import { AccountService } from './account.service';

// Its own module because it needs CalendarSyncService, and
// GoogleCalendarModule already imports UsersModule.
@Resolver(() => User)
export class AccountResolver {
  constructor(
    private readonly accountService: AccountService,
    private readonly usersService: UsersService,
  ) {}

  @ResolveField(() => Int)
  ownedSharedListCount(@Parent() user: User) {
    return this.accountService.ownedSharedListCount(user.id);
  }

  // Takes no id: only ever the caller's own account.
  @Mutation(() => Boolean)
  @NotForDemo()
  async deleteAccount(@CurrentUser() identity: Identity) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.accountService.deleteAccount(user.id);
  }
}
