import {
  Args,
  ID,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { ListShare } from './list-share.model';
import { ListsService } from '../lists/lists.service';
import { UsersService } from '../users/users.service';
import { ListSharesService } from './list-shares.service';
import { CurrentUser } from '../identity/current-user.decorator';
import type { Identity } from '../identity/identity.types';
import { NotForDemo } from '../identity/demo-identity';
import { Invitation } from './invitation.model';
import { Loaders } from '../graphql/loaders.decorator';
import type { GqlLoaders } from '../graphql/loaders';

@Resolver(() => ListShare)
export class ListSharesResolver {
  constructor(
    private readonly listsService: ListsService,
    private readonly usersService: UsersService,
    private readonly listSharesService: ListSharesService,
  ) {}

  @ResolveField()
  list(@Parent() listShare: ListShare, @Loaders() loaders: GqlLoaders) {
    return loaders.listById.load(listShare.listId);
  }

  @Mutation(() => Invitation)
  @NotForDemo()
  async inviteToList(
    @CurrentUser() identity: Identity,
    @Args('listId', { type: () => ID }) listId: string,
    @Args('email') email: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listSharesService.invite(user, listId, email);
  }

  @Query(() => [ListShare])
  async pendingInvites(@CurrentUser() identity: Identity) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listSharesService.pendingInvites(user.id);
  }

  @Mutation(() => ListShare)
  async acceptInvite(
    @CurrentUser() identity: Identity,
    @Args('shareId', { type: () => ID }) shareId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listSharesService.acceptInvite(user.id, shareId);
  }

  @Mutation(() => ListShare)
  async declineInvite(
    @CurrentUser() identity: Identity,
    @Args('shareId', { type: () => ID }) shareId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listSharesService.declineInvite(user.id, shareId);
  }

  @Mutation(() => Boolean)
  async removeCollaborator(
    @CurrentUser() identity: Identity,
    @Args('listId', { type: () => ID }) listId: string,
    @Args('targetUserId', { type: () => ID }) targetUserId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listSharesService.removeCollaborator(
      user.id,
      listId,
      targetUserId,
    );
  }

  @Mutation(() => Boolean)
  async leaveList(
    @CurrentUser() identity: Identity,
    @Args('listId', { type: () => ID }) listId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listSharesService.leaveList(user.id, listId);
  }
}
