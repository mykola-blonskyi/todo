import { graphqlFetch } from '@shared/lib/graphql-client';
import type { Identity } from '@shared/lib/identity';

export const GOOGLE_OAUTH_STATE_COOKIE = 'google_oauth_state';

// Must exactly match what was sent to Google's authorization endpoint - the
// token exchange (backend GoogleCalendarService.connect) re-validates it.
export function googleCalendarRedirectUri(): string {
  return `${process.env.APP_URL}/api/google/calendar/callback`;
}

// The backend owns the Rule 33 gate; both routes ask it rather than
// duplicating the check or parsing a mutation's error message.
export async function googleCalendarAvailable(
  identity: Identity,
): Promise<boolean> {
  const { me } = await graphqlFetch<{
    me: { googleCalendarAvailable: boolean };
  }>(
    `query GoogleCalendarAvailable { me { googleCalendarAvailable } }`,
    {},
    identity,
  );
  return me.googleCalendarAvailable;
}
