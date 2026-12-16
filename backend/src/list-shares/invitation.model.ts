import { Field, ID, ObjectType } from '@nestjs/graphql';
import { ListShareStatus } from '@prisma/client';

// The Owner's view of an invitation to a List or ListTemplate: the address
// alone, never a name or image, so the answer is the same whether or not the
// address belongs to a registered User (business-rules.md Rule 4).
@ObjectType()
export class Invitation {
  @Field(() => ID)
  userId: string;

  @Field()
  email: string;

  @Field(() => ListShareStatus)
  status: ListShareStatus;
}
