'use server';

import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { redirect } from '@shared/lib/i18n/navigation';
import { graphqlFetch } from '@shared/lib/graphql-client';
import { sendInvitation } from './invite';
import type { InviteOutcome } from './types';

export async function inviteToListAction(
  listId: string,
  email: string,
): Promise<InviteOutcome> {
  const outcome = await sendInvitation(
    `mutation InviteToList($listId: ID!, $email: String!) {
      inviteToList(listId: $listId, email: $email) { userId }
    }`,
    { listId, email },
  );

  if (outcome === 'sent') {
    revalidatePath('/[locale]/lists/[id]', 'page');
  }
  return outcome;
}

export async function acceptInviteAction(shareId: string) {
  await graphqlFetch(
    `mutation AcceptInvite($shareId: ID!) { acceptInvite(shareId: $shareId) { id } }`,
    { shareId },
  );

  revalidatePath('/[locale]', 'page');
}

export async function declineInviteAction(shareId: string) {
  await graphqlFetch(
    `mutation DeclineInvite($shareId: ID!) { declineInvite(shareId: $shareId) { id } }`,
    { shareId },
  );

  revalidatePath('/[locale]', 'page');
}

export async function acceptTemplateInviteAction(inviteId: string) {
  await graphqlFetch(
    `mutation AcceptTemplateInvite($inviteId: ID!) { acceptTemplateInvite(inviteId: $inviteId) { id } }`,
    { inviteId },
  );

  revalidatePath('/[locale]', 'page');
}

export async function declineTemplateInviteAction(inviteId: string) {
  await graphqlFetch(
    `mutation DeclineTemplateInvite($inviteId: ID!) { declineTemplateInvite(inviteId: $inviteId) { id } }`,
    { inviteId },
  );

  revalidatePath('/[locale]', 'page');
}

export async function removeCollaboratorAction(
  listId: string,
  targetUserId: string,
) {
  await graphqlFetch(
    `mutation RemoveCollaborator($listId: ID!, $targetUserId: ID!) {
      removeCollaborator(listId: $listId, targetUserId: $targetUserId)
    }`,
    { listId, targetUserId },
  );

  revalidatePath('/[locale]/lists/[id]', 'page');
}

export async function leaveListAction(listId: string) {
  await graphqlFetch(
    `mutation LeaveList($listId: ID!) { leaveList(listId: $listId) }`,
    { listId },
  );

  revalidatePath('/[locale]', 'page');
  const locale = await getLocale();
  redirect({ href: '/', locale });
}
