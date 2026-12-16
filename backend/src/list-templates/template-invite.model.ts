import { Field, ID, ObjectType } from '@nestjs/graphql';
import { ListShareStatus } from '@prisma/client';

// What an invitee may see of the ListTemplate they are invited to, before and
// after answering - mirrors ListSummary for a ListShare.
@ObjectType()
export class TemplateSummary {
  @Field(() => ID)
  id: string;

  @Field()
  title: string;
}

// The invitee's side of a TemplateCollaborator (business-rules.md Rule 14).
@ObjectType()
export class TemplateInvite {
  @Field(() => ID)
  id: string;

  @Field(() => ListShareStatus)
  status: ListShareStatus;

  @Field()
  invitedAt: Date;

  @Field(() => Date, { nullable: true })
  respondedAt: Date | null;

  @Field(() => TemplateSummary)
  template: TemplateSummary;
}
