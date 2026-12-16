'use server';

import { revalidatePath } from 'next/cache';
import { graphqlFetch, limitReached } from '@shared/lib/graphql-client';
import type { LimitName } from '@shared/lib/limits';

export async function createCategoryAction(
  formData: FormData,
): Promise<LimitName | undefined> {
  const name = formData.get('name');
  if (typeof name !== 'string' || !name.trim()) {
    return;
  }

  try {
    await graphqlFetch(
      `mutation CreateCategory($name: String!) {
        createCategory(name: $name) { id }
      }`,
      { name },
    );
  } catch (error) {
    const limit = limitReached(error);
    if (!limit) throw error;
    return limit;
  }

  revalidatePath('/[locale]/categories', 'page');
}

export async function renameCategoryAction(
  id: string,
  formData: FormData,
): Promise<LimitName | undefined> {
  const name = formData.get('name');
  if (typeof name !== 'string' || !name.trim()) {
    return;
  }

  try {
    await graphqlFetch(
      `mutation RenameCategory($id: ID!, $name: String!) {
        renameCategory(id: $id, name: $name) { id }
      }`,
      { id, name },
    );
  } catch (error) {
    const limit = limitReached(error);
    if (!limit) throw error;
    return limit;
  }

  revalidatePath('/[locale]/categories', 'page');
}

export async function deleteCategoryAction(id: string) {
  await graphqlFetch(
    `mutation DeleteCategory($id: ID!) { deleteCategory(id: $id) }`,
    { id },
  );

  revalidatePath('/[locale]/categories', 'page');
  revalidatePath('/[locale]', 'page');
}

export async function deleteCategoriesAction(
  ids: string[],
): Promise<{ succeededIds: string[]; failedIds: string[] }> {
  const { deleteCategories } = await graphqlFetch<{
    deleteCategories: { deletedIds: string[]; failedIds: string[] };
  }>(
    `mutation DeleteCategories($ids: [ID!]!) {
      deleteCategories(ids: $ids) { deletedIds failedIds }
    }`,
    { ids },
  );

  revalidatePath('/[locale]/categories', 'page');
  revalidatePath('/[locale]', 'page');
  return {
    succeededIds: deleteCategories.deletedIds,
    failedIds: deleteCategories.failedIds,
  };
}
