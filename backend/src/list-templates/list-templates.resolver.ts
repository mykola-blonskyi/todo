import {
  Args,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { ListTemplate } from './list-template.model';
import { ListTemplatesService } from './list-templates.service';
import { UsersService } from '../users/users.service';
import { PublicUser } from '../users/public-user.model';
import { CurrentUser } from '../identity/current-user.decorator';
import type { Identity } from '../identity/identity.types';
import { NotForDemo } from '../identity/demo-identity';
import { ListShareStatus, ListTemplateRecurrenceType } from '@prisma/client';
import { Invitation } from '../list-shares/invitation.model';
import { TemplateInvite } from './template-invite.model';
import { Loaders } from '../graphql/loaders.decorator';
import type { GqlLoaders } from '../graphql/loaders';

@Resolver(() => ListTemplate)
export class ListTemplatesResolver {
  constructor(
    private readonly listTemplatesService: ListTemplatesService,
    private readonly usersService: UsersService,
  ) {}

  @ResolveField(() => [PublicUser])
  collaborators(
    @Parent() template: ListTemplate,
    @Loaders() loaders: GqlLoaders,
  ) {
    return loaders.templateCollaboratorsByTemplateId.load(template.id);
  }

  // Every query that returns a ListTemplate is already scoped to its Owner.
  @ResolveField(() => [Invitation])
  invitations(
    @Parent() template: ListTemplate,
    @Loaders() loaders: GqlLoaders,
  ) {
    return loaders.invitationsByTemplateId.load(template.id);
  }

  @Query(() => [ListTemplate])
  async myListTemplates(@CurrentUser() identity: Identity) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.myListTemplates(user.id);
  }

  @Query(() => ListTemplate)
  async listTemplate(
    @CurrentUser() identity: Identity,
    @Args('id', { type: () => ID }) id: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.listTemplate(user.id, id);
  }

  @Query(() => [TemplateInvite])
  async pendingTemplateInvites(@CurrentUser() identity: Identity) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.pendingTemplateInvites(user.id);
  }

  @Mutation(() => TemplateInvite)
  async acceptTemplateInvite(
    @CurrentUser() identity: Identity,
    @Args('inviteId', { type: () => ID }) inviteId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.answerTemplateInvite(
      user.id,
      inviteId,
      ListShareStatus.accepted,
    );
  }

  @Mutation(() => TemplateInvite)
  async declineTemplateInvite(
    @CurrentUser() identity: Identity,
    @Args('inviteId', { type: () => ID }) inviteId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.answerTemplateInvite(
      user.id,
      inviteId,
      ListShareStatus.declined,
    );
  }

  @Mutation(() => ListTemplate)
  async createListTemplate(
    @CurrentUser() identity: Identity,
    @Args('title') title: string,
    @Args('taskTitles', { type: () => [String] }) taskTitles: string[],
    @Args('recurrenceType', { type: () => ListTemplateRecurrenceType })
    recurrenceType: ListTemplateRecurrenceType,
    @Args('timezone') timezone: string,
    @Args('weekDays', { type: () => [Int], nullable: true })
    weekDays?: number[],
    @Args('dayOfMonth', { type: () => Int, nullable: true })
    dayOfMonth?: number,
    @Args('intervalDays', { type: () => Int, nullable: true })
    intervalDays?: number,
    @Args('streakDays', { type: () => Int, nullable: true })
    streakDays?: number,
    @Args('streakStartDate', { type: () => Date, nullable: true })
    streakStartDate?: Date,
    @Args('defaultCategoryId', { type: () => ID, nullable: true })
    defaultCategoryId?: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.createListTemplate(user.id, {
      title,
      taskTitles,
      recurrenceType,
      timezone,
      weekDays,
      dayOfMonth,
      intervalDays,
      streakDays,
      streakStartDate,
      defaultCategoryId,
    });
  }

  @Mutation(() => ListTemplate)
  async updateListTemplate(
    @CurrentUser() identity: Identity,
    @Args('id', { type: () => ID }) id: string,
    @Args('title', { nullable: true }) title?: string,
    @Args('taskTitles', { type: () => [String], nullable: true })
    taskTitles?: string[],
    @Args('recurrenceType', {
      type: () => ListTemplateRecurrenceType,
      nullable: true,
    })
    recurrenceType?: ListTemplateRecurrenceType,
    @Args('weekDays', { type: () => [Int], nullable: true })
    weekDays?: number[],
    @Args('dayOfMonth', { type: () => Int, nullable: true })
    dayOfMonth?: number,
    @Args('intervalDays', { type: () => Int, nullable: true })
    intervalDays?: number,
    @Args('streakDays', { type: () => Int, nullable: true })
    streakDays?: number,
    @Args('streakStartDate', { type: () => Date, nullable: true })
    streakStartDate?: Date,
    @Args('timezone', { nullable: true }) timezone?: string,
    @Args('defaultCategoryId', { type: () => ID, nullable: true })
    defaultCategoryId?: string | null,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.updateListTemplate(user.id, id, {
      title,
      taskTitles,
      recurrenceType,
      weekDays,
      dayOfMonth,
      intervalDays,
      streakDays,
      streakStartDate,
      timezone,
      defaultCategoryId,
    });
  }

  @Mutation(() => ListTemplate)
  async pauseListTemplate(
    @CurrentUser() identity: Identity,
    @Args('id', { type: () => ID }) id: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.pauseListTemplate(user.id, id);
  }

  @Mutation(() => ListTemplate)
  async resumeListTemplate(
    @CurrentUser() identity: Identity,
    @Args('id', { type: () => ID }) id: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.resumeListTemplate(user.id, id);
  }

  @Mutation(() => Boolean)
  async deleteListTemplate(
    @CurrentUser() identity: Identity,
    @Args('id', { type: () => ID }) id: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.deleteListTemplate(user.id, id);
  }

  @Mutation(() => Invitation)
  @NotForDemo()
  async inviteToTemplate(
    @CurrentUser() identity: Identity,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('email') email: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.invite(user, templateId, email);
  }

  @Mutation(() => Boolean)
  async removeTemplateCollaborator(
    @CurrentUser() identity: Identity,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('targetUserId', { type: () => ID }) targetUserId: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.listTemplatesService.removeTemplateCollaborator(
      user.id,
      templateId,
      targetUserId,
    );
  }
}
