import { NextRequest, NextResponse } from 'next/server';
import { endSession } from '@features/auth/lib/end-session';
import { getIdentity } from '@shared/lib/identity';
import { graphqlFetch, isAccountDeleted } from '@shared/lib/graphql-client';
import { routing } from '@shared/lib/i18n/routing';
import { LOCALE_COOKIE, parseLocale } from '@shared/lib/i18n/config';

// Where fetchNavData sends a session whose account was deleted elsewhere
// (Rule 31). A bare GET must not sign anyone out - any page could link here -
// so the backend is asked again, and only its ACCOUNT_DELETED ends the
// session. Outside proxy.ts's page gate (its matcher skips /api).
export async function GET(request: NextRequest) {
  const locale =
    parseLocale(request.nextUrl.searchParams.get('locale')) ??
    parseLocale(request.cookies.get(LOCALE_COOKIE)?.value) ??
    routing.defaultLocale;

  const identity = await getIdentity(request);
  if (identity) {
    try {
      await graphqlFetch(`query Me { me { id } }`, undefined, identity);
    } catch (error) {
      if (isAccountDeleted(error)) {
        // Redirects by throwing.
        await endSession(`${process.env.APP_URL}/${locale}?accountDeleted=1`);
      }
    }
  }

  return NextResponse.redirect(new URL(`/${locale}`, process.env.APP_URL));
}
