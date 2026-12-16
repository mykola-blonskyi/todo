'use server';

import { revalidatePath } from 'next/cache';
import { graphqlFetch, limitReached } from '@shared/lib/graphql-client';
import type { LimitName } from '@shared/lib/limits';

async function addComment(
  target: { taskId?: string; listId?: string },
  formData: FormData,
): Promise<LimitName | undefined> {
  const body = formData.get('body');
  if (typeof body !== 'string' || !body.trim()) {
    return;
  }

  try {
    await graphqlFetch(
      `mutation AddComment($taskId: ID, $listId: ID, $body: String!) {
        addComment(taskId: $taskId, listId: $listId, body: $body) { id }
      }`,
      { taskId: target.taskId ?? null, listId: target.listId ?? null, body },
    );
  } catch (error) {
    const limit = limitReached(error);
    if (!limit) throw error;
    return limit;
  }

  revalidatePath('/[locale]/lists/[id]', 'page');
}

export async function addListCommentAction(
  listId: string,
  formData: FormData,
): Promise<LimitName | undefined> {
  return addComment({ listId }, formData);
}

export async function addTaskCommentAction(
  taskId: string,
  formData: FormData,
): Promise<LimitName | undefined> {
  return addComment({ taskId }, formData);
}
