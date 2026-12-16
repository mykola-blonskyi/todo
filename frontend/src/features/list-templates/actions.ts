'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from '@shared/lib/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { graphqlFetch, limitReached } from '@shared/lib/graphql-client';
import type { LimitName } from '@shared/lib/limits';
import type { RecurrenceType } from './types';
import { sendInvitation } from '@features/list-sharing/invite';
import type { InviteOutcome } from '@features/list-sharing';

export interface TemplateFormInput {
  title: string;
  taskTitles: string[];
  recurrenceType: RecurrenceType;
  weekDays?: number[];
  dayOfMonth?: number | null;
  intervalDays?: number | null;
  streakDays?: number | null;
  streakStartDate?: string | null;
  timezone: string;
}

export async function createListTemplateAction(
  input: TemplateFormInput,
): Promise<LimitName | undefined> {
  let data: { createListTemplate: { id: string } };
  try {
    data = await graphqlFetch<{ createListTemplate: { id: string } }>(
      `mutation CreateListTemplate($title: String!, $taskTitles: [String!]!, $recurrenceType: ListTemplateRecurrenceType!, $timezone: String!, $weekDays: [Int!], $dayOfMonth: Int, $intervalDays: Int, $streakDays: Int, $streakStartDate: DateTime) {
        createListTemplate(title: $title, taskTitles: $taskTitles, recurrenceType: $recurrenceType, timezone: $timezone, weekDays: $weekDays, dayOfMonth: $dayOfMonth, intervalDays: $intervalDays, streakDays: $streakDays, streakStartDate: $streakStartDate) { id }
      }`,
      { ...input },
    );
  } catch (error) {
    const limit = limitReached(error);
    if (!limit) throw error;
    return limit;
  }

  revalidatePath('/[locale]/templates', 'page');
  const locale = await getLocale();
  redirect({ href: `/templates/${data.createListTemplate.id}`, locale });
}

export async function updateListTemplateAction(
  id: string,
  input: TemplateFormInput,
): Promise<LimitName | undefined> {
  try {
    await graphqlFetch(
      `mutation UpdateListTemplate($id: ID!, $title: String, $taskTitles: [String!], $recurrenceType: ListTemplateRecurrenceType, $timezone: String, $weekDays: [Int!], $dayOfMonth: Int, $intervalDays: Int, $streakDays: Int, $streakStartDate: DateTime) {
        updateListTemplate(id: $id, title: $title, taskTitles: $taskTitles, recurrenceType: $recurrenceType, timezone: $timezone, weekDays: $weekDays, dayOfMonth: $dayOfMonth, intervalDays: $intervalDays, streakDays: $streakDays, streakStartDate: $streakStartDate) { id }
      }`,
      { ...input, id },
    );
  } catch (error) {
    const limit = limitReached(error);
    if (!limit) throw error;
    return limit;
  }

  revalidatePath('/[locale]/templates/[id]', 'page');
}

export async function pauseListTemplateAction(id: string) {
  await graphqlFetch(
    `mutation PauseListTemplate($id: ID!) { pauseListTemplate(id: $id) { id } }`,
    { id },
  );

  revalidatePath('/[locale]/templates', 'page');
  revalidatePath('/[locale]/templates/[id]', 'page');
}

export async function resumeListTemplateAction(id: string) {
  await graphqlFetch(
    `mutation ResumeListTemplate($id: ID!) { resumeListTemplate(id: $id) { id } }`,
    { id },
  );

  revalidatePath('/[locale]/templates', 'page');
  revalidatePath('/[locale]/templates/[id]', 'page');
}

export async function deleteListTemplateAction(id: string) {
  await graphqlFetch(
    `mutation DeleteListTemplate($id: ID!) { deleteListTemplate(id: $id) }`,
    { id },
  );

  revalidatePath('/[locale]/templates', 'page');
  const locale = await getLocale();
  redirect({ href: '/templates', locale });
}

export async function inviteToTemplateAction(
  templateId: string,
  email: string,
): Promise<InviteOutcome> {
  const outcome = await sendInvitation(
    `mutation InviteToTemplate($templateId: ID!, $email: String!) {
      inviteToTemplate(templateId: $templateId, email: $email) { userId }
    }`,
    { templateId, email },
  );

  if (outcome === 'sent') {
    revalidatePath('/[locale]/templates/[id]', 'page');
  }
  return outcome;
}

export async function removeTemplateCollaboratorAction(
  templateId: string,
  targetUserId: string,
) {
  await graphqlFetch(
    `mutation RemoveTemplateCollaborator($templateId: ID!, $targetUserId: ID!) {
      removeTemplateCollaborator(templateId: $templateId, targetUserId: $targetUserId)
    }`,
    { templateId, targetUserId },
  );

  revalidatePath('/[locale]/templates/[id]', 'page');
}
