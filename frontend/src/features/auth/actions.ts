'use server';

import { graphqlFetch } from '@shared/lib/graphql-client';
import { endSession } from './lib/end-session';

// Absolute URLs: signOut()'s own host detection resolves to the container's
// internal bind address behind Coolify/Traefik, the same gotcha proxy.ts
// documents for request.url.
export async function signOutAction(locale: string) {
  await endSession(`${process.env.APP_URL}/${locale}/login`);
}

// Rule 31. The backend deletes everything the caller owns; this session then
// ends like a sign-out, on the public home's confirmation.
export async function deleteAccountAction(locale: string) {
  await graphqlFetch<{ deleteAccount: boolean }>(
    `mutation DeleteAccount { deleteAccount }`,
  );
  await endSession(`${process.env.APP_URL}/${locale}?accountDeleted=1`);
}
