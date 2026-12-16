import {
  graphqlFetch,
  GraphQLRequestError,
  limitReached,
} from '@shared/lib/graphql-client';
import type { InviteOutcome } from './types';

const OUTCOME_BY_CODE: Record<string, InviteOutcome> = {
  BAD_REQUEST: 'invalid',
  CONFLICT: 'declined',
};

// Shared by the List and template invite actions. Returns what the form
// should say instead of throwing, so every refusal reaches the Owner as a
// message rather than an error page.
export async function sendInvitation(
  mutation: string,
  variables: Record<string, unknown>,
): Promise<InviteOutcome> {
  try {
    await graphqlFetch(mutation, variables);
    return 'sent';
  } catch (error) {
    const code = error instanceof GraphQLRequestError ? error.code : undefined;
    const outcome =
      limitReached(error) === 'invitationsPerDay'
        ? 'limit'
        : code
          ? OUTCOME_BY_CODE[code]
          : undefined;
    if (!outcome) {
      console.error('Could not send an invitation:', error);
    }
    return outcome ?? 'error';
  }
}
